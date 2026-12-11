// lib/nav-receipt/daily-report-run.ts
// The NAV receipt-report cron's actual logic (app/api/cron/nav-receipt-report+api.ts
// is auth + delegation only, mirroring lib/reminders/process.ts). See
// docs/plans/2026-09-21-nav-receipt-report-cron-retry-backfill.md for the
// design: a bounded 3-day Budapest-calendar backfill window, per
// (companyId, reportDate) idempotency with retry-in-place, and a per-run
// submission cap.
//
// 2026-09-29: ported onto the rebuilt eRECEIPT client
// (docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md). What changed with it:
//   - a day is no longer one aggregate but one report PER CURRENCY
//     (lib/receipts/daily-report.ts). Only the HUF group is submitted; every
//     non-HUF group is refused for lack of an exchange rate and recorded as
//     ONE "blocked" row per (company, date), kept out of the idempotency
//     bookkeeping below so it can neither hide nor be overwritten by the HUF
//     row;
//   - only "test" is ever called. There is no verified production eRECEIPT
//     host (lib/nav-receipt/environment.ts refuses to guess one), so a
//     production company is reported as production_not_supported and
//     nothing is sent;
//   - only the HUF receipts of a submitted day are flagged navSubmitted.
import { eq, isNotNull } from "drizzle-orm";

import { db } from "@/db";
import { company, navReceiptSubmission } from "@/db/schema";
import { addBudapestDays, budapestDateKey, budapestDayRange } from "@/lib/dates/budapest";
import { createId } from "@/lib/id";
import { decryptNavSecretOrPassthrough } from "@/lib/nav/credentials";
import { correctSubmittedDay, dayCorrectionNeed, isReplacedSubmissionStatus } from "@/lib/nav-receipt/day-correction";
import { submitReceiptDataReport } from "@/lib/nav-receipt/report";
import type {
  NavReceiptCredentials,
  NavReceiptEnvironment,
  NavReceiptSubmissionResult,
} from "@/lib/nav-receipt/types";
import { buildDailyReceiptReports } from "@/lib/receipts/daily-report";
import {
  isNavReceiptBlockedReason,
  MISSING_EXCHANGE_RATE,
  MISSING_VAT_RATE,
  type NavReceiptBlockedReason,
} from "@/lib/receipts/nav-error-code";
import { compareReceiptNumbers } from "@/lib/receipts/numbers";
import { getReceiptsByDateRange, markReceiptsSubmittedForRange } from "@/lib/receipts/service";

/** Nyugtaadat-szolgáltatás may be delivered until the end of the 3rd calendar
 * day after the day in question — walking this many days back each run is
 * enough to recover from a two-night outage without ever reporting outside
 * the legal deadline. See plan §2.1. */
export const RECEIPT_REPORT_BACKFILL_DAYS = 3;

/** Keeps a single invocation inside its Vercel time budget as the user base
 * grows; the remaining pairs stay eligible for the next run. See plan §2.6. */
export const MAX_SUBMISSIONS_PER_RUN = 50;

/** Below this age, a `pending` row is assumed to be another run's
 * in-progress attempt rather than one that crashed — see plan §2.2. */
export const IN_FLIGHT_THRESHOLD_MS = 15 * 60 * 1000;

/** The only currency InvoHub can report: a receipt stores no exchange rate. */
const REPORTABLE_CURRENCY = "HUF";

export type DailyReceiptReportResultStatus =
  | "submitted"
  | "failed"
  | "already_submitted"
  /** A submitted day changed since; NAV accepted the replacement report (/receipt/modify). */
  | "modified"
  /** A submitted day has nothing reportable any more; its report was invalidated at NAV. */
  | "invalidated"
  /** A submitted day changed since, but replacing its report at NAV failed (the old one stands). */
  | "correction_failed"
  | "in_flight"
  | "skipped_no_receipts"
  | "missing_credentials"
  | "blocked_missing_exchange_rate"
  | "blocked_missing_vat_rate"
  | "production_not_supported";

export type DailyReceiptReportResultEntry = {
  companyId: string;
  reportDate: string;
  status: DailyReceiptReportResultStatus;
  /** NAV's report id for the day (stored in nav_receipt_submission.transaction_id). */
  transactionId?: string;
  error?: string;
  attemptCount?: number;
};

export type DailyReceiptReportRunResult = {
  ok: true;
  windowDays: number;
  reportDates: string[];
  companiesProcessed: number;
  submitted: number;
  failed: number;
  skipped: number;
  /** Submitted days whose report was replaced or invalidated at NAV. */
  corrected: number;
  /** (company, date) pairs holding receipts that could not be reported (non-HUF, or total-only without a VAT rate). */
  blocked: number;
  truncated: boolean;
  results: DailyReceiptReportResultEntry[];
};

type NavReceiptSubmissionRow = typeof navReceiptSubmission.$inferSelect;
type CompanyRow = typeof company.$inferSelect;

function hasCredentials(comp: CompanyRow): boolean {
  return !!(comp.navTechnicalUser && comp.navTechnicalPassword && comp.navXmlSignKey && comp.taxNumber);
}

/** A row recording a refused non-HUF group — not a submission attempt.
 * nav_receipt_submission has no currency column, so the stable reason code
 * in errorMessage (lib/receipts/nav-error-code.ts) is the discriminator —
 * the receipt detail route relies on the same one. */
function isBlockedRow(row: NavReceiptSubmissionRow): boolean {
  return isNavReceiptBlockedReason(row.errorMessage);
}

function newestRowFor(rows: NavReceiptSubmissionRow[], reportDate: string): NavReceiptSubmissionRow | undefined {
  // Rows replaced at NAV (superseded / invalidated) are history, never retried in place.
  const forDate = rows.filter(
    (r) => r.reportDate === reportDate && !isBlockedRow(r) && !isReplacedSubmissionStatus(r.status)
  );
  if (forDate.length === 0) return undefined;
  return forDate.reduce((newest, row) =>
    new Date(row.updatedAt).getTime() > new Date(newest.updatedAt).getTime() ? row : newest
  );
}

function blockedRowFor(rows: NavReceiptSubmissionRow[], reportDate: string): NavReceiptSubmissionRow | undefined {
  return rows.find((r) => r.reportDate === reportDate && isBlockedRow(r));
}

/** Per plan §2.2: "any row status = 'submitted' -> nothing, no NAV call, no
 * insert" -- not just the newest row. The manual submit route
 * (app/api/receipts/[id]/submit-nav+api.ts) can legitimately write a second,
 * later row for the same (companyId, reportDate) that ends up "failed"
 * (there is deliberately no unique DB constraint, see
 * db/schema.ts's nav_receipt_sub_company_date_idx comment), which would
 * otherwise be newer than an earlier "submitted" row and hide it from
 * newestRowFor. */
function submittedRowFor(rows: NavReceiptSubmissionRow[], reportDate: string): NavReceiptSubmissionRow | undefined {
  const submitted = rows.filter((r) => r.reportDate === reportDate && r.status === "submitted");
  if (submitted.length === 0) return undefined;
  return submitted.reduce((newest, row) =>
    new Date(row.updatedAt).getTime() > new Date(newest.updatedAt).getTime() ? row : newest
  );
}

function openCredentials(comp: CompanyRow): NavReceiptCredentials {
  return {
    technicalUser: comp.navTechnicalUser!,
    technicalPassword: decryptNavSecretOrPassthrough(comp.navTechnicalPassword) ?? comp.navTechnicalPassword!,
    signingKey: decryptNavSecretOrPassthrough(comp.navXmlSignKey) ?? comp.navXmlSignKey!,
    taxNumber: comp.taxNumber!,
  };
}

function hufRange(dayReceipts: { currency: string; receiptNumber: string }[]) {
  const numbers = dayReceipts
    .filter((r) => r.currency === REPORTABLE_CURRENCY)
    .map((r) => r.receiptNumber)
    .sort(compareReceiptNumbers);
  return { startReceiptNumber: numbers[0] ?? "", endReceiptNumber: numbers[numbers.length - 1] ?? "" };
}

export async function runDailyReceiptReports(options?: {
  now?: Date;
  backfillDays?: number;
  maxSubmissions?: number;
}): Promise<DailyReceiptReportRunResult> {
  const now = options?.now ?? new Date();
  const backfillDays = options?.backfillDays ?? RECEIPT_REPORT_BACKFILL_DAYS;
  const maxSubmissions = options?.maxSubmissions ?? MAX_SUBMISSIONS_PER_RUN;

  const todayKey = budapestDateKey(now);
  const reportDates: string[] = [];
  for (let i = backfillDays; i >= 1; i--) {
    reportDates.push(addBudapestDays(todayKey, -i));
  }

  const companies = (await db
    .select()
    .from(company)
    .where(isNotNull(company.navTechnicalUser))) as CompanyRow[];

  const results: DailyReceiptReportResultEntry[] = [];
  let submitted = 0;
  let failed = 0;
  let skipped = 0;
  let corrected = 0;
  let blockedCount = 0;
  let submissionsAttempted = 0;
  let truncated = false;

  companyLoop: for (const comp of companies) {
    const existingRows = (await db
      .select()
      .from(navReceiptSubmission)
      .where(eq(navReceiptSubmission.companyId, comp.id))) as NavReceiptSubmissionRow[];

    for (const reportDate of reportDates) {
      if (submissionsAttempted >= maxSubmissions) {
        truncated = true;
        break companyLoop;
      }

      const newest = newestRowFor(existingRows, reportDate);

      const submittedRow = submittedRowFor(existingRows, reportDate);
      if (submittedRow) {
        // A day goes out once; afterwards it is only ever corrected, and only
        // when it changed (e.g. receipts issued after a manual submit that day).
        const canCall =
          comp.navEnvironment === "test" && hasCredentials(comp) && !!submittedRow.transactionId && !!submittedRow.vatBreakdown;
        if (!canCall) {
          results.push({ companyId: comp.id, reportDate, status: "already_submitted" });
          continue;
        }
        const { start, end } = budapestDayRange(reportDate);
        const dayReceipts = await getReceiptsByDateRange(comp.userId, start, end);
        const { reports } = buildDailyReceiptReports(dayReceipts, {
          taxPayerId: comp.taxNumber!,
          issuingSoftwareName: comp.navReceiptSoftwareId ?? "InvoHub",
          applicableDate: reportDate,
          vatExempt: comp.vatExempt,
        });
        const report = reports.find((r) => r.currency === REPORTABLE_CURRENCY);
        const need = dayCorrectionNeed(submittedRow, report);
        if (need === "same" || need === "unknown") {
          results.push({ companyId: comp.id, reportDate, status: "already_submitted" });
          continue;
        }

        submissionsAttempted += 1;
        let correction;
        try {
          correction = await correctSubmittedDay({
            row: submittedRow,
            need,
            report,
            userId: comp.userId,
            companyId: comp.id,
            reportDate,
            ...hufRange(dayReceipts),
            credentials: openCredentials(comp),
            env: "test",
          });
        } catch (e) {
          correction = { status: "failed" as const, error: e instanceof Error ? e.message : "Unknown error" };
        }

        if (correction.status === "failed") {
          failed += 1;
          results.push({ companyId: comp.id, reportDate, status: "correction_failed", error: correction.error });
          continue;
        }
        corrected += 1;
        if (correction.status === "invalidated") {
          results.push({ companyId: comp.id, reportDate, status: "invalidated" });
          continue;
        }
        let error = correction.error;
        try {
          await markReceiptsSubmittedForRange(comp.userId, start, end, REPORTABLE_CURRENCY);
        } catch (markError) {
          const msg = markError instanceof Error ? markError.message : "Unknown error";
          error = [error, `Modified at NAV but failed to flag receipts as submitted: ${msg}`].filter(Boolean).join(" ");
        }
        results.push({
          companyId: comp.id,
          reportDate,
          status: "modified",
          transactionId: correction.transactionId,
          ...(error ? { error } : {}),
        });
        continue;
      }

      if (newest?.status === "pending") {
        const ageMs = now.getTime() - new Date(newest.updatedAt).getTime();
        if (ageMs < IN_FLIGHT_THRESHOLD_MS) {
          results.push({ companyId: comp.id, reportDate, status: "in_flight" });
          continue;
        }
        // Stale pending — treat exactly like a failed row: retry in place.
      }

      if (comp.navEnvironment === "demo" || !hasCredentials(comp)) {
        results.push({ companyId: comp.id, reportDate, status: "missing_credentials" });
        continue;
      }

      if (comp.navEnvironment === "production") {
        // No verified production eRECEIPT host exists and this repo must
        // never call a NAV production endpoint (CLAUDE.md "NAV modes").
        results.push({ companyId: comp.id, reportDate, status: "production_not_supported" });
        continue;
      }
      const env: NavReceiptEnvironment = "test";

      const { start, end } = budapestDayRange(reportDate);
      const dayReceipts = await getReceiptsByDateRange(comp.userId, start, end);

      if (dayReceipts.length === 0) {
        results.push({ companyId: comp.id, reportDate, status: "skipped_no_receipts" });
        skipped += 1;
        continue;
      }

      const { reports, blocked } = buildDailyReceiptReports(dayReceipts, {
        taxPayerId: comp.taxNumber!,
        issuingSoftwareName: comp.navReceiptSoftwareId ?? "InvoHub",
        applicableDate: reportDate,
        vatExempt: comp.vatExempt,
      });

      if (blocked.length > 0) {
        // One blocked row per (company, date), refreshed in place — the cron
        // revisits each date on three consecutive nights and must not leave
        // three copies behind.
        const blockedReceipts = blocked.reduce((sum, group) => sum + group.receiptCount, 0);
        // One row per (company, date) holds one reason: a refused HUF day
        // (missing_vat_rate) outranks a refused foreign-currency group.
        const reason: NavReceiptBlockedReason = blocked.some((g) => g.reason === MISSING_VAT_RATE)
          ? MISSING_VAT_RATE
          : MISSING_EXCHANGE_RATE;
        const existingBlocked = blockedRowFor(existingRows, reportDate);
        const blockedAt = new Date();
        try {
          if (existingBlocked) {
            await db
              .update(navReceiptSubmission)
              .set({ receiptCount: blockedReceipts, errorMessage: reason, updatedAt: blockedAt })
              .where(eq(navReceiptSubmission.id, existingBlocked.id));
          } else {
            await db.insert(navReceiptSubmission).values({
              id: createId(),
              userId: comp.userId,
              companyId: comp.id,
              reportDate,
              status: "failed",
              receiptCount: blockedReceipts,
              cancelledCount: 0,
              errorMessage: reason,
              createdAt: blockedAt,
              updatedAt: blockedAt,
            });
          }
        } catch {
          // Recording a refusal is bookkeeping; failing to write it must not
          // stop the day's HUF report from going out.
        }
        blockedCount += 1;
        results.push({
          companyId: comp.id,
          reportDate,
          status: reason === MISSING_VAT_RATE ? "blocked_missing_vat_rate" : "blocked_missing_exchange_rate",
          error: reason,
        });
      }

      const report = reports.find((r) => r.currency === REPORTABLE_CURRENCY);
      if (!report) continue;

      const reportedNumbers = dayReceipts
        .filter((r) => r.currency === REPORTABLE_CURRENCY)
        .map((r) => r.receiptNumber)
        .sort(compareReceiptNumbers);
      const startReceiptNumber = reportedNumbers[0] ?? "";
      const endReceiptNumber = reportedNumbers[reportedNumbers.length - 1] ?? "";

      const attemptCount = (newest?.attemptCount ?? 0) + 1;
      const submissionId = newest?.id ?? createId();
      const vatBreakdownJson = JSON.stringify(report.vatCategoryItems);
      const startedAt = new Date();

      if (newest) {
        await db
          .update(navReceiptSubmission)
          .set({
            status: "pending",
            attemptCount,
            receiptCount: report.numberOfSaleDocument,
            cancelledCount: report.numberOfModifyingDocument,
            startReceiptNumber,
            endReceiptNumber,
            vatBreakdown: vatBreakdownJson,
            updatedAt: startedAt,
          })
          .where(eq(navReceiptSubmission.id, submissionId));
      } else {
        await db.insert(navReceiptSubmission).values({
          id: submissionId,
          userId: comp.userId,
          companyId: comp.id,
          reportDate,
          status: "pending",
          attemptCount,
          receiptCount: report.numberOfSaleDocument,
          cancelledCount: report.numberOfModifyingDocument,
          startReceiptNumber,
          endReceiptNumber,
          vatBreakdown: vatBreakdownJson,
          createdAt: startedAt,
          updatedAt: startedAt,
        });
      }

      submissionsAttempted += 1;

      // navTechnicalPassword/navXmlSignKey are AES-256-GCM encrypted at rest
      // (lib/nav/credentials.ts) — decrypt before use; legacy plaintext rows
      // pass through unchanged. Decryption can throw (unset/invalid
      // NAV_CREDENTIALS_KEY, tampered/corrupted ciphertext) — that must
      // resolve this row like any other per-company failure (see the catch
      // below), not abort the whole run and leave the row stuck "pending".
      let credentials: NavReceiptCredentials;
      try {
        credentials = {
          technicalUser: comp.navTechnicalUser!,
          technicalPassword:
            decryptNavSecretOrPassthrough(comp.navTechnicalPassword) ?? comp.navTechnicalPassword!,
          signingKey: decryptNavSecretOrPassthrough(comp.navXmlSignKey) ?? comp.navXmlSignKey!,
          taxNumber: comp.taxNumber!,
        };
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : "Unknown error";
        const finishedAt = new Date();

        await db
          .update(navReceiptSubmission)
          .set({ status: "failed", errorMessage: errorMsg, updatedAt: finishedAt })
          .where(eq(navReceiptSubmission.id, submissionId));

        failed += 1;
        results.push({ companyId: comp.id, reportDate, status: "failed", error: errorMsg, attemptCount });
        continue;
      }

      let navResult: NavReceiptSubmissionResult;
      try {
        navResult = await submitReceiptDataReport(report, credentials, env);
      } catch (e) {
        // Never leave the row stuck "pending" — a thrown error from the NAV
        // call itself (timeout, network failure, …) must still resolve to
        // "failed" so a later run's retry-in-place picks it up. One
        // company's outage must not skip the next company or date. This
        // catch is scoped to the NAV call only — a failure recording the
        // *result* of a successful call is handled separately below, since
        // that is not a NAV-level failure and must never be miscoded as one
        // (that would make retry-in-place re-send an already-accepted
        // report).
        const errorMsg = e instanceof Error ? e.message : "Unknown error";
        const finishedAt = new Date();

        await db
          .update(navReceiptSubmission)
          .set({
            status: "failed",
            errorMessage: errorMsg,
            updatedAt: finishedAt,
          })
          .where(eq(navReceiptSubmission.id, submissionId));

        failed += 1;
        results.push({
          companyId: comp.id,
          reportDate,
          status: "failed",
          error: errorMsg,
          attemptCount,
        });
        continue;
      }

      const finalStatus = navResult.ok ? "submitted" : "failed";
      const finishedAt = new Date();

      try {
        await db
          .update(navReceiptSubmission)
          .set({
            status: finalStatus,
            transactionId: navResult.reportId ?? null,
            errorMessage: navResult.error ?? null,
            submittedAt: navResult.ok ? finishedAt : null,
            updatedAt: finishedAt,
          })
          .where(eq(navReceiptSubmission.id, submissionId));
      } catch (writeError) {
        const writeErrorMsg = writeError instanceof Error ? writeError.message : "Unknown error";

        if (!navResult.ok) {
          // NAV itself already rejected this report, so nothing is lost by
          // treating this as an ordinary failure — the row's on-disk status
          // is still whatever it was before this write attempt (a "pending"
          // written above), which retry-in-place will still pick up next
          // run exactly like any other failed attempt.
          failed += 1;
          results.push({
            companyId: comp.id,
            reportDate,
            status: "failed",
            error: `NAV rejected (${navResult.error ?? "unknown reason"}) and recording the result also failed: ${writeErrorMsg}`,
            attemptCount,
          });
          continue;
        }

        // NAV already accepted this report — do NOT reclassify the row as
        // "failed" here. That is exactly the double-submission risk this
        // cron exists to avoid: retry-in-place only skips rows it can see
        // are "submitted", and a wrongly-"failed" row would be re-sent to a
        // real government API next run. Leave the row's on-disk status
        // ("pending", written above before the NAV call) untouched, surface
        // the write failure for operator visibility, and keep going so this
        // one row's outage doesn't stall the rest of the run.
        submitted += 1;
        results.push({
          companyId: comp.id,
          reportDate,
          status: "submitted",
          transactionId: navResult.reportId,
          error: `NAV accepted (report id ${navResult.reportId ?? "unknown"}) but recording the result failed and the row could not be marked submitted: ${writeErrorMsg}`,
          attemptCount,
        });
        continue;
      }

      if (navResult.ok) {
        try {
          // Only what was actually reported: the day's non-HUF receipts were
          // refused above and must not read as submitted.
          await markReceiptsSubmittedForRange(comp.userId, start, end, REPORTABLE_CURRENCY);
        } catch (markError) {
          // The submission row is already safely persisted as "submitted"
          // above — failing to flip the receipts' navSubmitted badge is a
          // secondary, non-idempotency-risking failure. Log it in the
          // result and move on.
          const markErrorMsg = markError instanceof Error ? markError.message : "Unknown error";
          submitted += 1;
          results.push({
            companyId: comp.id,
            reportDate,
            status: "submitted",
            transactionId: navResult.reportId,
            error: `Submitted to NAV but failed to flag receipts as submitted: ${markErrorMsg}`,
            attemptCount,
          });
          continue;
        }
        submitted += 1;
      } else {
        failed += 1;
      }

      results.push({
        companyId: comp.id,
        reportDate,
        status: finalStatus,
        transactionId: navResult.reportId,
        error: navResult.error,
        attemptCount,
      });
    }
  }

  return {
    ok: true,
    windowDays: backfillDays,
    reportDates,
    companiesProcessed: companies.length,
    submitted,
    failed,
    skipped,
    corrected,
    blocked: blockedCount,
    truncated,
    results,
  };
}
