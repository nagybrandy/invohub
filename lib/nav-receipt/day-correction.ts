// lib/nav-receipt/day-correction.ts
// Correcting a day that NAV already accepted (spec v1.3 §2.1.5 /receipt/modify,
// §2.1.6 /receipt/invalidate). A day can change after its report went out: the
// manual "submit to NAV" button reports the day as it stands at that moment, so
// receipts issued later the same day were never in it. The cron and the manual
// route both compare the stored report with the day's figures now and, when
// they differ, replace the report at NAV:
//   - modify: NAV records a new report (new id) and invalidates the old one.
//     The old row becomes "superseded" (its id kept for audit), a new
//     "submitted" row carries the new id. A report can be modified only once,
//     its successor can be modified again.
//   - invalidate: the day has nothing reportable any more; the row becomes
//     "invalidated".
// Only the "test" environment is ever called (CLAUDE.md "NAV modes"); callers
// check that before calling.
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { navReceiptSubmission } from "@/db/schema";
import { createId } from "@/lib/id";

import { invalidateReceiptDataReport, modifyReceiptDataReport } from "./report";
import type { DailyReceiptReport, NavReceiptCredentials, NavReceiptEnvironment } from "./types";

/** Row statuses that no longer stand for the day at NAV. */
export const REPLACED_SUBMISSION_STATUSES = ["superseded", "invalidated"] as const;

export function isReplacedSubmissionStatus(status: string): boolean {
  return (REPLACED_SUBMISSION_STATUSES as readonly string[]).includes(status);
}

type SubmittedRow = {
  id: string;
  transactionId: string | null;
  vatBreakdown: string | null;
  receiptCount: number;
  cancelledCount: number;
};

export type DayCorrectionNeed = "same" | "modify" | "invalidate" | "unknown";

/**
 * What a submitted day needs, comparing what was sent (the row) with the day's
 * HUF report now. "unknown": the row has no NAV id or no stored breakdown (an
 * old row), so nothing can be compared and nothing is sent.
 */
export function dayCorrectionNeed(row: SubmittedRow, report: DailyReceiptReport | undefined): DayCorrectionNeed {
  if (!row.transactionId || !row.vatBreakdown) return "unknown";
  if (!report) return "invalidate";
  const same =
    JSON.stringify(report.vatCategoryItems) === row.vatBreakdown &&
    report.numberOfSaleDocument === row.receiptCount &&
    report.numberOfModifyingDocument === row.cancelledCount;
  return same ? "same" : "modify";
}

export type DayCorrectionResult =
  | { status: "modified"; transactionId: string; submissionId: string; error?: string }
  | { status: "invalidated" }
  | { status: "failed"; error: string };

export async function correctSubmittedDay(input: {
  row: SubmittedRow;
  need: "modify" | "invalidate";
  report: DailyReceiptReport | undefined;
  userId: string;
  companyId: string;
  reportDate: string;
  startReceiptNumber: string;
  endReceiptNumber: string;
  credentials: NavReceiptCredentials;
  env: NavReceiptEnvironment;
}): Promise<DayCorrectionResult> {
  const { row, need, report } = input;
  const oldId = row.transactionId!;

  if (need === "invalidate") {
    let result;
    try {
      result = await invalidateReceiptDataReport(oldId, input.credentials, input.env);
    } catch (e) {
      return { status: "failed", error: e instanceof Error ? e.message : "NAV invalidation failed." };
    }
    if (!result.ok) return { status: "failed", error: result.error ?? "NAV invalidation failed." };
    await db
      .update(navReceiptSubmission)
      .set({ status: "invalidated", updatedAt: new Date() })
      .where(eq(navReceiptSubmission.id, row.id));
    return { status: "invalidated" };
  }

  let result;
  try {
    result = await modifyReceiptDataReport(oldId, report!, input.credentials, input.env);
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : "NAV modification failed." };
  }
  if (!result.ok || !result.reportId) return { status: "failed", error: result.error ?? "NAV modification failed." };

  // NAV has accepted the new report and invalidated the old one. Record the new
  // one first: if this write fails, the old row still reads "submitted" (no
  // double report), and the error names the new id for an operator.
  const now = new Date();
  const submissionId = createId();
  try {
    await db.insert(navReceiptSubmission).values({
      id: submissionId,
      userId: input.userId,
      companyId: input.companyId,
      reportDate: input.reportDate,
      status: "submitted",
      attemptCount: 1,
      transactionId: result.reportId,
      receiptCount: report!.numberOfSaleDocument,
      cancelledCount: report!.numberOfModifyingDocument,
      startReceiptNumber: input.startReceiptNumber,
      endReceiptNumber: input.endReceiptNumber,
      vatBreakdown: JSON.stringify(report!.vatCategoryItems),
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await db
      .update(navReceiptSubmission)
      .set({ status: "superseded", updatedAt: now })
      .where(eq(navReceiptSubmission.id, row.id));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    return {
      status: "modified",
      transactionId: result.reportId,
      submissionId,
      error: `NAV accepted the modification (new report id ${result.reportId}, replacing ${oldId}) but recording it failed: ${msg}`,
    };
  }
  return { status: "modified", transactionId: result.reportId, submissionId };
}
