// lib/invoices/service.ts
// Server-side invoice CRUD against Neon via Drizzle.
import { invoiceIssuedProps } from "@/lib/analytics/invoice-props";
import { track } from "@/lib/analytics/track";
import { and, count, desc, eq, gte, ilike, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { hasAdvanceDeductions } from "@/lib/invoices/advance-deduction";
import { resolveAdvanceDeductions, resolveMirroredDeductions } from "@/lib/invoices/advance-guard";
import { findDeductedAdvanceIds } from "@/lib/invoices/advance-store";
import { isIssuedDocument } from "@/lib/invoices/issued";
import { monthIssueDateRange } from "@/lib/invoices/list-query";
import { loadLatestNavStatusByInvoice } from "@/lib/nav/latest-submission-store";
import { navIndicatorFor } from "@/lib/nav/nav-indicator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { invoice, invoiceLineItem } from "@/db/schema";
import { runInTransaction, type DbTransaction } from "@/db/transaction";
import { autoSavePartnerForInvoice, type PartnerAutoSaveResult } from "@/lib/clients/auto-save";
import { assertCanIssueDocument } from "@/lib/billing/enforce";
import { billingEnforcementEnabled } from "@/lib/billing/entitlements";
import {
  EuBuyerVatNumberMissingError,
  FulfillmentDateRequiredError,
  InvoiceAlreadyFinalizedError,
  LegacyVatCategoryError,
  VatChoiceNotAllowedError,
} from "@/lib/invoices/errors";
import { isLegacyVatCategory } from "@/lib/invoices/vat";
import { vatNoticesForLine } from "@/lib/invoices/vat-notices";
import { buyerHasTaxNumber, vatChoiceProblem } from "@/lib/invoices/vat-choices";
import { getMissingCompanyProfileFields } from "@/lib/companies/completeness";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createId } from "@/lib/id";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { buildInvoiceFromProforma } from "@/lib/invoices/convert-proforma";
import { buildModificationDraftLineItems } from "@/lib/invoices/modification-lines";
import {
  INVOICE_LIST_LIMIT,
  INVOICE_LIST_MAX_LIMIT,
} from "@/lib/invoices/constants";
import {
  mapInvoiceFromDb,
  mapLineItemFromDb,
  mapInvoiceToDb,
  mapLineItemToDb,
} from "@/lib/invoices/mappers";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { generateNextInvoiceNumber } from "@/lib/invoices/numbering";
import { applyRecurringIssueRules } from "@/lib/recurring/issue-rules";
import { getRecurringOrigin } from "@/lib/recurring/origin";
import { getPdfTemplate } from "@/lib/invoices/pdf-template/service";
import type { InvoicePdfTemplate } from "@/lib/invoices/pdf-template/types";
import { deriveInvoiceStatusFromPayment } from "@/lib/invoices/payment-status";
import { computeReversedPayment, type PrePaymentSnapshot } from "@/lib/invoices/reverse-payment";
import type { InvoiceListFilters } from "@/lib/invoices/list-query";
import type {
  Invoice,
  InvoiceLineItem,
  InvoiceDocumentType,
  PaymentMethod,
} from "@/lib/invoices/types";
import { hasBuyerAddress, hasInvoiceNumber } from "@/lib/invoices/types";

export { EuBuyerVatNumberMissingError, InvoiceAlreadyFinalizedError, LegacyVatCategoryError };

export type InvoiceListOptions = {
  limit?: number;
  offset?: number;
} & InvoiceListFilters;

export type InvoiceListResult = {
  invoices: Invoice[];
  total: number;
  limit: number;
  offset: number;
};

export type InvoiceStats = {
  count: number;
  thisMonthCount: number;
  monthlyTotal: number;
};

function clampLimit(limit: number | undefined): number {
  const value = limit ?? INVOICE_LIST_LIMIT;
  return Math.min(Math.max(1, value), INVOICE_LIST_MAX_LIMIT);
}

/**
 * Exported (not just internal) so the "needsExchangeRate" clause can be
 * unit-tested structurally without a live Postgres connection — see
 * lib/invoices/service.test.ts.
 */
export function buildInvoiceListWhere(userId: string, options: InvoiceListOptions) {
  const clauses = [eq(invoice.userId, userId)];

  if (options.status) {
    clauses.push(eq(invoice.status, options.status));
  }

  const search = options.search?.trim();
  if (search) {
    const pattern = `%${search}%`;
    clauses.push(
      or(
        ilike(invoice.clientName, pattern),
        ilike(invoice.invoiceNumber, pattern),
        ilike(invoice.clientTaxNumber, pattern),
      )!,
    );
  }

  if (options.month) {
    // one calendar month of issue dates — half-open, so "2026-09" never leaks
    // into October
    const { start, end } = monthIssueDateRange(options.month);
    clauses.push(gte(invoice.issueDate, start), lt(invoice.issueDate, end));
  }

  if (options.needsExchangeRate) {
    // Issued documents only (same rule as invoiceMatchesListFilters): a draft
    // gets its rate at finalize time, a díjbekérő is never submitted, so
    // neither can be "blocked from NAV" by a missing rate.
    clauses.push(
      and(
        ne(invoice.currency, "HUF"),
        or(isNull(invoice.exchangeRate), lte(invoice.exchangeRate, "0"))!,
        ne(invoice.status, "draft"),
        ne(invoice.status, "proforma"),
        ne(invoice.documentType, "proforma"),
      )!,
    );
  }

  if (options.navFailed) {
    // The invoice's LATEST NAV submission ended in error/aborted — the same
    // rule navIndicatorFor applies after the query, expressed in SQL so the
    // filter and its count come from the database, not from a loaded page.
    clauses.push(
      sql`exists (select 1 from nav_submission s where s.invoice_id = ${invoice.id} and lower(s.status) in ('error', 'aborted') and not exists (select 1 from nav_submission s2 where s2.invoice_id = s.invoice_id and s2.created_at > s.created_at))`,
    );
  }

  return and(...clauses);
}

async function loadLineItemsForInvoices(invoiceIds: string[]) {
  if (invoiceIds.length === 0) return new Map<string, typeof invoiceLineItem.$inferSelect[]>();

  const rows = await db
    .select()
    .from(invoiceLineItem)
    .where(inArray(invoiceLineItem.invoiceId, invoiceIds));

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = grouped.get(row.invoiceId) ?? [];
    list.push(row);
    grouped.set(row.invoiceId, list);
  }
  return grouped;
}

export async function countInvoices(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(invoice)
    .where(eq(invoice.userId, userId));
  return row?.value ?? 0;
}

export async function getInvoiceStats(userId: string): Promise<InvoiceStats> {
  const total = await countInvoices(userId);
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const monthEnd = nextMonth.toISOString().slice(0, 10);

  // "E hónapban kiállítva": only issued documents count — see isIssuedDocument.
  // The WHERE mirrors that rule so the scan never loads a month's drafts; the
  // predicate stays the definition, applied once more below so the two can't
  // drift apart.
  const monthScan = await db
    .select()
    .from(invoice)
    .where(
      and(
        eq(invoice.userId, userId),
        gte(invoice.issueDate, monthStart),
        lt(invoice.issueDate, monthEnd),
        ne(invoice.status, "draft"),
        ne(invoice.status, "proforma"),
        ne(invoice.documentType, "proforma")
      )
    );
  const monthRows = monthScan.filter(isIssuedDocument);

  const itemsByInvoice = await loadLineItemsForInvoices(monthRows.map((row) => row.id));
  let monthlyTotal = 0;

  for (const row of monthRows) {
    const items = itemsByInvoice.get(row.id) ?? [];
    monthlyTotal += calculateInvoiceTotals(items.map(mapLineItemFromDb)).totalAmount;
  }

  return {
    count: total,
    thisMonthCount: monthRows.length,
    monthlyTotal,
  };
}

export async function listInvoices(
  userId: string,
  options: InvoiceListOptions = {}
): Promise<InvoiceListResult> {
  const limit = clampLimit(options.limit);
  const offset = Math.max(0, options.offset ?? 0);
  const where = buildInvoiceListWhere(userId, options);

  const [totalRow, rows] = await Promise.all([
    db.select({ value: count() }).from(invoice).where(where),
    db
      .select()
      .from(invoice)
      .where(where)
      .orderBy(desc(invoice.issueDate))
      .limit(limit)
      .offset(offset),
  ]);

  const itemsByInvoice = await loadLineItemsForInvoices(rows.map((row) => row.id));
  // The list dot follows the latest nav_submission per row (one page-sized
  // query), not "has a number" — see lib/nav/nav-indicator.ts.
  const latestNav = await loadLatestNavStatusByInvoice(rows.map((row) => row.id));
  const invoices = rows.map((row) => ({
    ...mapInvoiceFromDb(row, itemsByInvoice.get(row.id) ?? []),
    navStatus: navIndicatorFor(row, latestNav.get(row.id)),
  }));

  return {
    invoices,
    total: totalRow[0]?.value ?? 0,
    limit,
    offset,
  };
}

/** @deprecated Prefer listInvoices — kept for callers that need every row. */
export async function listAllInvoices(userId: string): Promise<Invoice[]> {
  const { invoices } = await listInvoices(userId, {
    limit: INVOICE_LIST_MAX_LIMIT,
    offset: 0,
  });
  return invoices;
}

/**
 * Fetches every invoice with issueDate in [from, to] by paginating the SQL
 * query (date range pushed into WHERE, not filtered in JS afterwards), so
 * exports are never silently truncated at the list page cap.
 */
export async function listInvoicesInDateRange(
  userId: string,
  from: string,
  to: string
): Promise<Invoice[]> {
  const where = and(
    eq(invoice.userId, userId),
    gte(invoice.issueDate, from),
    lte(invoice.issueDate, to)
  );

  const pageSize = 500;
  const all: Invoice[] = [];
  let offset = 0;

  for (;;) {
    const rows = await db
      .select()
      .from(invoice)
      .where(where)
      .orderBy(desc(invoice.issueDate))
      .limit(pageSize)
      .offset(offset);

    if (rows.length === 0) break;

    const itemsByInvoice = await loadLineItemsForInvoices(rows.map((row) => row.id));
    for (const row of rows) {
      all.push(mapInvoiceFromDb(row, itemsByInvoice.get(row.id) ?? []));
    }

    if (rows.length < pageSize) break;
    offset += pageSize;
  }

  return all;
}

async function loadLineItems(invoiceId: string) {
  return db
    .select()
    .from(invoiceLineItem)
    .where(eq(invoiceLineItem.invoiceId, invoiceId));
}

export async function getInvoiceById(
  userId: string,
  id: string
): Promise<Invoice | null> {
  const [row] = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.id, id), eq(invoice.userId, userId)));

  if (!row) return null;
  const items = await loadLineItems(row.id);
  return mapInvoiceFromDb(row, items);
}

function issueYearOf(isoDate: string): number {
  const year = new Date(isoDate).getFullYear();
  return Number.isNaN(year) ? new Date().getFullYear() : year;
}

/**
 * Thrown by upsertInvoice (the single choke point every
 * finalize path — upsertInvoice, finalizeInvoice, createInvoiceFromPayload,
 * updateDraftInvoiceFromPayload, sendInvoiceNotificationEmail's
 * finalize-on-send — goes through) when a document is about to be assigned
 * a real, continuous invoice number but the seller's profile is missing
 * mandatory Áfa tv. 169. § fields. Callers translate this into a 422 with
 * code "companyProfileIncomplete" instead of letting an incomplete legal
 * document get a number.
 */
export class CompanyProfileIncompleteError extends Error {
  readonly code = "companyProfileIncomplete" as const;
  readonly missingFields: string[];

  constructor(missingFields: string[]) {
    super("Company profile is incomplete — finalizing an invoice requires name, taxNumber, zipCode, city and address.");
    this.name = "CompanyProfileIncompleteError";
    this.missingFields = missingFields;
  }
}

/**
 * Numbers are assigned at finalize time: a draft keeps invoiceNumber == "" so
 * duplicating/editing it never burns a sequence slot. The moment status
 * moves off "draft", the next number is allocated (see
 * lib/invoices/numbering.ts) unless one is already set.
 */
function needsNumberAssignment(data: Invoice): boolean {
  return data.status !== "draft" && !hasInvoiceNumber(data);
}

/** The document a storno / helyesbítő corrects (plan-limit exemption is verified against it). */
function referencedDocumentOf(data: Invoice): string | undefined {
  if (data.documentType === "storno") return data.originalInvoiceId;
  if (data.documentType === "modify") return data.modifiesInvoiceId;
  return undefined;
}

function isIssuedAndNumbered(row: Pick<Invoice, "status" | "invoiceNumber">): boolean {
  return row.status !== "draft" && hasInvoiceNumber(row);
}

/**
 * A legal invoice may only get a number once the seller's own company
 * profile has the mandatory Áfa tv. 169. § fields (throws
 * CompanyProfileIncompleteError otherwise).
 */
async function assertCompanyProfileComplete(userId: string): Promise<NonNullable<Awaited<ReturnType<typeof getCompanyByUserId>>>> {
  const company = await getCompanyByUserId(userId);
  const missingFields = getMissingCompanyProfileFields(company);
  if (missingFields.length > 0 || !company) {
    throw new CompanyProfileIncompleteError(missingFields);
  }
  return company;
}

/**
 * [NEEDS SIGN-OFF: tax] The server-side twin of the composer's finalize check:
 * every issuing path (assistant issue_invoice, API, e-mail finalize-on-send)
 * reaches here before a number is taken. A proforma is not an accounting
 * document, and a storno / helyesbítő keeps the corrected invoice's treatment,
 * so those are not judged.
 */
function assertVatChoicesFit(data: Invoice, issuer: { vatExempt?: boolean | null }): void {
  if (data.documentType === "proforma" || data.documentType === "storno" || data.documentType === "modify") return;
  const ctx = { sellerVatExempt: issuer.vatExempt === true, buyerHasTaxNumber: buyerHasTaxNumber({ taxNumber: data.clientTaxNumber }) };
  data.lineItems.forEach((line, index) => {
    const problem = vatChoiceProblem(line, ctx);
    if (problem) throw new VatChoiceNotAllowedError(problem, index);
  });
}

/** The neon-http `db` or a runInTransaction `tx` — both drizzle PgDatabase instances. */
type InvoiceWriter = Pick<PgDatabase<PgQueryResultHKT, any, any>, "insert" | "update" | "delete">;

/**
 * Writes the invoice row and replaces its line items through `executor`.
 * `pdfTemplateSnapshot` is passed only by the finalize path; every other save
 * leaves the column as it is (mapInvoiceToDb never includes it).
 */
async function writeInvoiceRows(
  executor: InvoiceWriter,
  userId: string,
  data: Invoice,
  existing: Invoice | null,
  now: Date,
  pdfTemplateSnapshot?: InvoicePdfTemplate,
  /** Server-side moment of issuance; set exactly when this write issues the document. */
  issuedAt?: Date
): Promise<void> {
  const row = {
    ...mapInvoiceToDb(
      {
        ...data,
        createdAt: existing?.createdAt ?? data.createdAt,
        updatedAt: now.toISOString(),
      },
      userId
    ),
    ...(pdfTemplateSnapshot ? { pdfTemplateSnapshot } : {}),
    ...(issuedAt ? { issuedAt } : {}),
  };

  if (existing) {
    await executor
      .update(invoice)
      .set({ ...row, updatedAt: now })
      .where(and(eq(invoice.id, data.id), eq(invoice.userId, userId)));
    await executor.delete(invoiceLineItem).where(eq(invoiceLineItem.invoiceId, data.id));
  } else {
    await executor.insert(invoice).values({
      ...row,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (data.lineItems.length > 0) {
    await executor.insert(invoiceLineItem).values(
      data.lineItems.map((item, index) => ({
        ...mapLineItemToDb(item, data.id, index),
        createdAt: now,
        updatedAt: now,
      }))
    );
  }
}

/**
 * Inserts a brand-new DRAFT with its line items through `executor` (the
 * recurring-invoice cron passes a transaction). company_id stays null, the
 * same as every normal draft (writeInvoiceRows resets it anyway).
 */
export async function insertDraftInvoice(
  executor: InvoiceWriter,
  userId: string,
  data: Invoice,
  now: Date = new Date()
): Promise<void> {
  if (data.status !== "draft") throw new Error("insertDraftInvoice only accepts drafts");
  await executor.insert(invoice).values({
    ...mapInvoiceToDb(data, userId),
    createdAt: now,
    updatedAt: now,
  });
  if (data.lineItems.length > 0) {
    await executor.insert(invoiceLineItem).values(
      data.lineItems.map((item, index) => ({
        ...mapLineItemToDb(item, data.id, index),
        createdAt: now,
        updatedAt: now,
      }))
    );
  }
}

/**
 * Saves an invoice. When the save finalizes it (status off "draft", no number
 * yet) this is the single choke point every finalize path goes through —
 * finalizeInvoice, POST/PATCH /api/invoices, createInvoiceFromPayload,
 * updateDraftInvoiceFromPayload, sendInvoiceNotificationEmail's
 * finalize-on-send, storno — and it is gapless (23/2014. NGM rendelet
 * 8. § (1) a)):
 *
 * 1. Every check that can refuse the finalize runs BEFORE the transaction
 *    (finalized lock, company profile); callers check buyer address and
 *    fill exchange rates before calling in.
 * 2. One transaction (db/transaction.ts) then: locks the invoice row and
 *    re-checks it was not finalized concurrently, increments
 *    document_sequence (row lock held until COMMIT, so concurrent
 *    finalizations in the same series get consecutive numbers), writes the
 *    invoice with its number and status, and replaces its line items.
 *    Any failure rolls the counter back with everything else — no burnt
 *    number, no numbered invoice without its lines.
 *    The same write freezes the current PDF appearance onto the document
 *    (invoice.pdf_template_snapshot), read before the transaction.
 * 3. NAV auto-submit is the callers' job, after this returns (i.e. after
 *    COMMIT) — never inside the transaction.
 *
 * A save that doesn't assign a number (drafts, mark-paid, …) never touches
 * document_sequence and writes through the HTTP client as before.
 */
export async function upsertInvoice(
  userId: string,
  input: Invoice
): Promise<Invoice> {
  const now = new Date();
  let data = input;
  const existing = await getInvoiceById(userId, data.id);
  // A draft generated by a recurring schedule (it has a recurring_invoice_run
  // row) leaves draft only with a teljesítés date the user entered, and a stale
  // issue date is reset to today (lib/recurring/issue-rules.ts). Owner-gated.
  if (existing?.status === "draft" && data.status !== "draft" && (await getRecurringOrigin(userId, data.id))) {
    data = applyRecurringIssueRules(data, todayBudapestIso(now));
  }
  let partnerAutoSave: PartnerAutoSaveResult | undefined;

  // Végszámla: while the content can still change (new or draft), every
  // advance-deduction line is re-derived from the stored advance and checked
  // (same account, issued, same partner/currency, not already deducted) —
  // the composer's lines are never trusted. Throws AdvanceDeductionError.
  // An issued invoice keeps its lines, so mark-paid etc. never re-verify.
  // A storno / helyesbítő mirrors the lines of the final invoice it refers to:
  // its deduction lines are checked against THAT invoice, never trusted.
  const mirrorsFinalInvoice = data.documentType === "storno" || data.documentType === "modify";
  if (
    mirrorsFinalInvoice &&
    hasAdvanceDeductions(data.lineItems) &&
    (!existing || existing.status === "draft")
  ) {
    const sourceId = data.documentType === "modify" ? data.modifiesInvoiceId : data.originalInvoiceId;
    const source = sourceId ? await getInvoiceById(userId, sourceId) : null;
    data = { ...data, lineItems: resolveMirroredDeductions(data, source) };
  }

  // A plain final invoice's deductions are verified INSIDE the write
  // transaction, after row-locking the advances (SELECT … FOR UPDATE, in id
  // order so two saves can't deadlock): two concurrent drafts deducting the
  // same advance serialize on that lock, and the second one then sees the
  // first one's committed deduction line.
  const guardDeductions =
    !mirrorsFinalInvoice && hasAdvanceDeductions(data.lineItems) && (!existing || existing.status === "draft");

  async function verifyDeductionsLocked(tx: Parameters<Parameters<typeof runInTransaction>[0]>[0], inv: Invoice): Promise<Invoice> {
    const advanceIds = Array.from(
      new Set(inv.lineItems.map((line) => line.advanceDeduction?.advanceInvoiceId).filter((id): id is string => !!id))
    ).sort();
    for (const advanceId of advanceIds) {
      await tx
        .select({ id: invoice.id })
        .from(invoice)
        .where(and(eq(invoice.id, advanceId), eq(invoice.userId, userId)))
        .for("update");
    }
    return {
      ...inv,
      lineItems: await resolveAdvanceDeductions(inv, {
        loadAdvance: (id) => getInvoiceById(userId, id),
        findDeducted: (ids, except) => findDeductedAdvanceIds(userId, ids, except, tx),
      }),
    };
  }

  // A document that leaves draft carrying a client-supplied number is as much
  // a NEW issuance as one we number ourselves: it must be counted/checked too.
  const suppliedNumberIssuance =
    !needsNumberAssignment(data) && data.status !== "draft" && hasInvoiceNumber(data) && !(existing && isIssuedAndNumbered(existing));

  // Analytics: true for every path that turns this into a NEW issued document.
  const issuance = needsNumberAssignment(data) || suppliedNumberIssuance;

  if (suppliedNumberIssuance && billingEnforcementEnabled()) {
    await runInTransaction(async (tx) => {
      await assertCanIssueDocument(userId, data.documentType, { tx, referencedDocumentId: referencedDocumentOf(data) });
      const verified = guardDeductions ? await verifyDeductionsLocked(tx, data) : data;
      await writeInvoiceRows(tx, userId, verified, existing, now, undefined, now);
    });
  } else if (!needsNumberAssignment(data)) {
    if (guardDeductions) {
      await runInTransaction(async (tx) => {
        const verified = await verifyDeductionsLocked(tx, data);
        await writeInvoiceRows(tx, userId, verified, existing, now, undefined, suppliedNumberIssuance ? now : undefined);
      });
    } else {
      await writeInvoiceRows(db, userId, data, existing, now, undefined, suppliedNumberIssuance ? now : undefined);
    }
  } else {
    // --- Validation: everything that can throw, before the transaction. ---
    if (existing && isIssuedAndNumbered(existing)) {
      throw new InvoiceAlreadyFinalizedError(existing.invoiceNumber);
    }
    // A storno mirrors its (already issued) original line for line, so it may
    // keep a legacy AHK category; NAV submission stays blocked for it exactly
    // as for the original (buildNavInvoiceXml refuses AHK).
    // TODO(needs-human-review): pending NAV/tax sign-off on how a legacy AHK
    // invoice is to be cancelled/corrected.
    const isStorno = data.documentType === "storno";
    if (!isStorno && data.lineItems.some((line) => isLegacyVatCategory(line.vatCategory))) {
      throw new LegacyVatCategoryError();
    }
    // EUFAD37/KBAET need the buyer's community VAT number (NAV #69): refuse
    // before a number is taken. A storno/proforma is not checked here (a storno
    // mirrors an invoice that already passed; a proforma is not reported).
    if (
      !isStorno &&
      data.documentType !== "proforma" &&
      data.lineItems.some((line) =>
        vatNoticesForLine(line.vatCategory, {
          taxNumber: data.clientTaxNumber,
          euVatNumber: data.clientEuVatNumber,
        }).includes("buyerCommunityVatMissing")
      )
    ) {
      throw new EuBuyerVatNumberMissingError();
    }
    const issuer = await assertCompanyProfileComplete(userId);
    assertVatChoicesFit(data, issuer);
    // The PDF appearance as of issuance is frozen onto the document in the
    // same write that numbers it, so a later template change never restyles it.
    const appearance = await getPdfTemplate(userId);
    const year = issueYearOf(data.issueDate);

    // --- Atomic: number + invoice row + line items, or nothing. ---
    await runInTransaction(async (tx) => {
      if (existing) {
        const [locked] = await tx
          .select({ invoiceNumber: invoice.invoiceNumber, status: invoice.status })
          .from(invoice)
          .where(and(eq(invoice.id, data.id), eq(invoice.userId, userId)))
          .for("update");
        if (locked && isIssuedAndNumbered(locked as Pick<Invoice, "status" | "invoiceNumber">)) {
          throw new InvoiceAlreadyFinalizedError(locked.invoiceNumber);
        }
      }
      // Plan limit (no-op unless BILLING_ENFORCEMENT_ENABLED): counted and
      // checked on this transaction with the account row locked, so
      // concurrent issues cannot overshoot. Runs before a number is taken.
      await assertCanIssueDocument(userId, data.documentType, { tx, referencedDocumentId: referencedDocumentOf(data) });
      const verified = guardDeductions ? await verifyDeductionsLocked(tx, data) : data;
      const invoiceNumber = await generateNextInvoiceNumber(userId, verified.documentType, year, tx, issuer.invoicePrefix);
      await writeInvoiceRows(tx, userId, { ...verified, invoiceNumber }, existing, now, appearance, now);
    });

    // Best effort, strictly AFTER commit: saving the buyer as a partner must
    // never fail or roll back issuance (the gapless-number transaction is not
    // widened). Covers every finalize path since they all end up here.
    try {
      partnerAutoSave = await autoSavePartnerForInvoice(userId, data);
    } catch (error) {
      console.error("[partner-autosave] failed; invoice was issued anyway", error);
    }
  }

  const saved = await getInvoiceById(userId, data.id);
  if (!saved) throw new Error("Failed to save invoice.");
  if (issuance) await track("invoice_issued", { userId, entityId: data.id }, invoiceIssuedProps(data));
  if (partnerAutoSave) {
    // Transient, never persisted; session routes pass it through for the toast.
    saved.partnerAutoSave = partnerAutoSave;
    if (partnerAutoSave.action !== "skipped") saved.clientId = partnerAutoSave.clientId;
  }
  return saved;
}

export type FinalizeInvoiceResult =
  | { ok: true; invoice: Invoice }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "not_draft" }
  | { ok: false; reason: "buyer_address_missing" }
  | { ok: false; reason: "fulfillment_date_required" }
  | { ok: false; reason: "company_profile_incomplete"; missingFields: string[] }
  | { ok: false; reason: "vat_choice_not_allowed"; problem: VatChoiceNotAllowedError["problem"]; lineIndex: number }
  | { ok: false; reason: "legacy_vat_category" }
  | { ok: false; reason: "eu_buyer_vat_missing" };

/**
 * Turns a draft into an issued document — the same "Véglegesítés" action
 * the composer offers (components/invoices/composer/composer-logic.ts's
 * resolveStatusForAction for action "finalize": proforma stays "proforma",
 * everything else becomes "unpaid"). Numbering goes through the exact same
 * path as everywhere else — upsertInvoice's atomic numbering transaction —
 * never a second numbering path. Refuses anything that isn't currently a
 * draft (already-finalized documents keep their number forever), and
 * refuses (without allocating a number) an invoice whose buyer name/address
 * is incomplete — Áfa tv. 169. § e) requires both on the finished document
 * (see hasBuyerAddress in lib/invoices/types.ts), and refuses to assign a
 * number at all when the seller's company profile is incomplete
 * (CompanyProfileIncompleteError from upsertInvoice, raised before any number is allocated).
 */
export async function finalizeInvoice(
  userId: string,
  id: string
): Promise<FinalizeInvoiceResult> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status !== "draft") return { ok: false, reason: "not_draft" };
  // A proforma (díjbekérő) is never an accounting document under Áfa tv.
  // 169. § — this branch normally never runs for one anyway, since the
  // composer never leaves a proforma in status "draft" (resolveStatusForAction
  // resolves it straight to "proforma"), but the external API can create a
  // draft with an arbitrary documentType, so check explicitly.
  if (existing.documentType !== "proforma" && !hasBuyerAddress(existing)) {
    return { ok: false, reason: "buyer_address_missing" };
  }

  const nextStatus: Invoice["status"] =
    existing.documentType === "proforma" ? "proforma" : "unpaid";
  try {
    const saved = await upsertInvoice(userId, {
      ...existing,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true, invoice: saved };
  } catch (error) {
    if (error instanceof CompanyProfileIncompleteError) {
      return { ok: false, reason: "company_profile_incomplete", missingFields: error.missingFields };
    }
    if (error instanceof LegacyVatCategoryError) {
      return { ok: false, reason: "legacy_vat_category" };
    }
    if (error instanceof EuBuyerVatNumberMissingError) {
      return { ok: false, reason: "eu_buyer_vat_missing" };
    }
    // A recurring-origin draft needs a teljesítés date the user entered.
    if (error instanceof VatChoiceNotAllowedError) {
      return { ok: false, reason: "vat_choice_not_allowed", problem: error.problem, lineIndex: error.lineIndex };
    }
    if (error instanceof FulfillmentDateRequiredError) {
      return { ok: false, reason: "fulfillment_date_required" };
    }
    // Lost a race against a concurrent finalize of the same draft — the
    // transaction rolled back without taking a number.
    if (error instanceof InvoiceAlreadyFinalizedError) {
      return { ok: false, reason: "not_draft" };
    }
    throw error;
  }
}

export async function deleteInvoiceById(
  userId: string,
  id: string
): Promise<boolean> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return false;
  await db
    .delete(invoice)
    .where(and(eq(invoice.id, id), eq(invoice.userId, userId)));
  return true;
}

export type DeleteDraftInvoiceResult = "not_found" | "not_draft" | "deleted";

/**
 * DELETE /api/v1/invoices/:id — draft only. Continuous numbering means a
 * finalized document must never be deletable, so this refuses anything
 * that isn't currently a draft instead of falling through to
 * deleteInvoiceById (which has no such guard — it backs the internal,
 * session-authenticated route where the UI never offers delete on a
 * finalized document either, but enforces it in the screen, not the API).
 */
export async function deleteDraftInvoiceById(
  userId: string,
  id: string
): Promise<DeleteDraftInvoiceResult> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return "not_found";
  if (existing.status !== "draft") return "not_draft";
  // The delete itself is conditional: the status may have changed (finalized
  // in another tab/request) since the check above.
  const deleted = await db
    .delete(invoice)
    .where(and(eq(invoice.id, id), eq(invoice.userId, userId), eq(invoice.status, "draft")))
    .returning({ id: invoice.id });
  if (deleted.length === 0) return "not_draft";
  return "deleted";
}

/** Draft copy with a blank number — it only gets one once finalized (never "-COPY"). */
export function duplicateInvoice(source: Invoice): Invoice {
  const now = new Date().toISOString();
  const docType: InvoiceDocumentType =
    source.documentType === "storno" || source.documentType === "modify"
      ? "invoice"
      : source.documentType;
  return {
    ...source,
    id: createId(),
    invoiceNumber: "",
    documentType: docType,
    status: "draft",
    originalInvoiceId: undefined,
    modifiesInvoiceId: undefined,
    modificationIndex: undefined,
    paymentMethod: undefined,
    paidAt: undefined,
    paidAmount: undefined,
    // A copy never inherits the deduction lines: the advances stay deducted by
    // the source (and a second deduction is refused) — the composer re-offers
    // whichever advances are open.
    lineItems: source.lineItems
      .filter((item) => !item.advanceDeduction)
      .map((item) => ({
        ...item,
        id: createId(),
      })),
    createdAt: now,
    updatedAt: now,
  };
}

/** Negated line items for a storno document (pure — used by createStornoInvoice). */
export function buildStornoLineItems(source: Invoice): InvoiceLineItem[] {
  return source.lineItems.map((item) => ({
    ...item,
    id: createId(),
    quantity: -Math.abs(item.quantity),
  }));
}

/**
 * Creates the storno document (its own number, via the shared invoice
 * sequence) and flips the original invoice to status "cancelled". Both
 * directions of the link are then queryable: storno.originalInvoiceId, and
 * `listInvoices({ ... })`/getInvoiceById callers can look up storno docs by
 * originalInvoiceId == original.id for the reverse link in the detail UI.
 */
export async function createStornoInvoice(
  userId: string,
  source: Invoice
): Promise<Invoice> {
  const now = new Date().toISOString();
  const storno: Invoice = {
    ...source,
    id: createId(),
    invoiceNumber: "",
    documentType: "storno",
    status: "sent",
    lineItems: buildStornoLineItems(source),
    notes: `Sztornó – eredeti bizonylat: ${source.invoiceNumber || source.id}`,
    originalInvoiceId: source.id,
    modifiesInvoiceId: undefined,
    modificationIndex: undefined,
    paymentMethod: undefined,
    paidAt: undefined,
    paidAmount: undefined,
    createdAt: now,
    updatedAt: now,
  };

  const saved = await upsertInvoice(userId, storno);
  await db
    .update(invoice)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(invoice.id, source.id), eq(invoice.userId, userId)));

  return saved;
}

/** Invoices whose modifiesInvoiceId points at sourceId (storno docs are excluded by caller). */
export async function findInvoicesReferencing(
  userId: string,
  field: "originalInvoiceId" | "modifiesInvoiceId" | "convertedFromInvoiceId",
  sourceId: string
): Promise<Invoice[]> {
  const column =
    field === "originalInvoiceId"
      ? invoice.originalInvoiceId
      : field === "modifiesInvoiceId"
        ? invoice.modifiesInvoiceId
        : invoice.convertedFromInvoiceId;
  const rows = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.userId, userId), eq(column, sourceId)));
  const itemsByInvoice = await loadLineItemsForInvoices(rows.map((row) => row.id));
  return rows.map((row) => mapInvoiceFromDb(row, itemsByInvoice.get(row.id) ?? []));
}

/**
 * Starts a helyesbítő (correction) document as a minimal draft. NAV reads
 * MODIFY lines as differences, so the draft starts at a zero difference:
 * each original line appears reversed (negated quantity) and as an editable
 * copy (see lib/invoices/modification-lines.ts). modificationIndex counts prior corrections
 * against the same original so NAV XML can report which correction this is.
 */
export async function createModificationDraft(
  userId: string,
  source: Invoice
): Promise<Invoice> {
  const now = new Date().toISOString();
  const priorModifications = await findInvoicesReferencing(
    userId,
    "modifiesInvoiceId",
    source.id
  );
  const draft: Invoice = {
    ...source,
    id: createId(),
    invoiceNumber: "",
    documentType: "modify",
    status: "draft",
    lineItems: buildModificationDraftLineItems(source.lineItems),
    notes: `Helyesbítő – eredeti bizonylat: ${source.invoiceNumber || source.id}`,
    originalInvoiceId: undefined,
    modifiesInvoiceId: source.id,
    modificationIndex: priorModifications.length + 1,
    paymentMethod: undefined,
    paidAt: undefined,
    paidAmount: undefined,
    createdAt: now,
    updatedAt: now,
  };
  return upsertInvoice(userId, draft);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * "Számla készítése ebből" — turns a paid díjbekérő into a draft invoice
 * (see lib/invoices/convert-proforma.ts for the pure build). Persisted as a
 * draft, so upsertInvoice never allocates a document_sequence number here —
 * numbering only happens once the user finalizes the draft in the composer.
 */
export async function convertProformaToInvoice(
  userId: string,
  proforma: Invoice
): Promise<Invoice> {
  const draft = buildInvoiceFromProforma(proforma, todayIsoDate());
  return upsertInvoice(userId, draft);
}

/**
 * The non-cancelled invoice already converted from this díjbekérő, if any
 * (used to refuse converting the same proforma twice). A cancelled
 * conversion does not block a retry.
 */
export async function findExistingConversion(
  userId: string,
  proformaId: string
): Promise<Invoice | null> {
  const candidates = await findInvoicesReferencing(userId, "convertedFromInvoiceId", proformaId);
  return candidates.find((inv) => inv.status !== "cancelled") ?? null;
}

/**
 * For a page of díjbekérő rows, maps each proforma id that already has a
 * *live* (non-cancelled) conversion to that conversion's invoice id — used
 * by the list screen to show "Számlázva" / "Számla megnyitása" instead of
 * the convert action (AC12-17). A single IN query, never a full-table scan;
 * an empty input short-circuits without touching the DB.
 */
export async function findLiveConversionsForProformas(
  userId: string,
  proformaIds: string[]
): Promise<Record<string, string>> {
  if (proformaIds.length === 0) return {};

  const rows = await db
    .select({ id: invoice.id, convertedFromInvoiceId: invoice.convertedFromInvoiceId })
    .from(invoice)
    .where(
      and(
        eq(invoice.userId, userId),
        inArray(invoice.convertedFromInvoiceId, proformaIds),
        ne(invoice.status, "cancelled")
      )
    );

  const result: Record<string, string> = {};
  for (const row of rows) {
    if (row.convertedFromInvoiceId) {
      result[row.convertedFromInvoiceId] = row.id;
    }
  }
  return result;
}

export type MarkInvoicePaidInput = {
  paymentMethod?: PaymentMethod;
  /** ISO date/time; defaults to now. */
  paidAt?: string;
  /**
   * The amount of *this* payment (not the invoice's running total-paid) —
   * defaults to the full outstanding balance (total minus amount already
   * paid). Accumulated onto invoice.paidAmount, never overwrites it, so
   * recording a second partial payment adds to the first instead of
   * clobbering it.
   */
  paidAmount?: number;
};

export type ReverseInvoicePaymentResult =
  | { ok: true; invoice: Invoice }
  | { ok: false; reason: "not_found" | "cancelled" | "paid_amount_too_low" };

/**
 * Undoes one payment recorded by markInvoicePaid (bank-match undo). When the
 * result is back at the snapshot's paid amount the pre-payment status / paidAt
 * / method are restored exactly (so "sent" returns as "sent"); otherwise the
 * status is re-derived. markInvoicePaid itself is unchanged.
 */
export async function reverseInvoicePayment(
  userId: string,
  id: string,
  input: { amount: number; restore?: PrePaymentSnapshot }
): Promise<ReverseInvoicePaymentResult> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return { ok: false, reason: "not_found" };
  const totals = calculateInvoiceTotals(existing.lineItems);
  const result = computeReversedPayment(
    {
      status: existing.status,
      paidAmount: existing.paidAmount ?? 0,
      paidAt: existing.paidAt,
      paymentMethod: existing.paymentMethod,
      dueDate: existing.dueDate,
    },
    totals.totalAmount,
    input.amount,
    input.restore
  );
  if (!result.ok) return result;
  const saved = await upsertInvoice(userId, {
    ...existing,
    ...result.patch,
    updatedAt: new Date().toISOString(),
  });
  return { ok: true, invoice: saved };
}

/**
 * Row-locks (SELECT ... FOR UPDATE, in id order so concurrent callers cannot
 * deadlock) the user's invoices inside a runInTransaction `tx` and returns
 * them fresh. Used by the bank reconciliation so that "is it still open?" is
 * judged on the locked state, not on a stale read.
 */
export async function lockInvoicesForUpdate(
  tx: DbTransaction,
  userId: string,
  ids: string[]
): Promise<Invoice[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select()
    .from(invoice)
    .where(and(eq(invoice.userId, userId), inArray(invoice.id, ids)))
    .orderBy(invoice.id)
    .for("update");
  if (rows.length === 0) return [];
  const items = await tx
    .select()
    .from(invoiceLineItem)
    .where(inArray(invoiceLineItem.invoiceId, rows.map((r) => r.id)));
  return rows.map((row) =>
    mapInvoiceFromDb(
      row,
      items.filter((i) => i.invoiceId === row.id)
    )
  );
}

/** markInvoicePaid's arithmetic on an invoice that is already locked, written through `tx`. */
export async function markInvoicePaidLocked(
  tx: DbTransaction,
  userId: string,
  existing: Invoice,
  input: MarkInvoicePaidInput
): Promise<Invoice> {
  const totals = calculateInvoiceTotals(existing.lineItems);
  const paidAt = input.paidAt ?? new Date().toISOString();
  const alreadyPaid = existing.paidAmount ?? 0;
  const outstanding = Math.max(0, totals.totalAmount - alreadyPaid);
  const paidAmount = alreadyPaid + (input.paidAmount ?? outstanding);
  const updated: Invoice = {
    ...existing,
    paymentMethod: input.paymentMethod ?? existing.paymentMethod,
    paidAt,
    paidAmount,
    status: deriveInvoiceStatusFromPayment(totals.totalAmount, paidAmount, existing.dueDate, new Date(paidAt)),
    updatedAt: new Date().toISOString(),
  };
  await writeInvoiceRows(tx, userId, updated, existing, new Date());
  return updated;
}

/** reverseInvoicePayment on an invoice that is already locked, written through `tx`. */
export async function reverseInvoicePaymentLocked(
  tx: DbTransaction,
  userId: string,
  existing: Invoice,
  input: { amount: number; restore?: PrePaymentSnapshot }
): Promise<ReverseInvoicePaymentResult> {
  const totals = calculateInvoiceTotals(existing.lineItems);
  const result = computeReversedPayment(
    {
      status: existing.status,
      paidAmount: existing.paidAmount ?? 0,
      paidAt: existing.paidAt,
      paymentMethod: existing.paymentMethod,
      dueDate: existing.dueDate,
    },
    totals.totalAmount,
    input.amount,
    input.restore
  );
  if (!result.ok) return result;
  const updated: Invoice = { ...existing, ...result.patch, updatedAt: new Date().toISOString() };
  await writeInvoiceRows(tx, userId, updated, existing, new Date());
  return { ok: true, invoice: updated };
}

/** "Fizetettnek jelölés" — records payment and derives paid/partially_paid/unpaid/overdue. */
export async function markInvoicePaid(
  userId: string,
  id: string,
  input: MarkInvoicePaidInput = {}
): Promise<Invoice | null> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return null;

  const totals = calculateInvoiceTotals(existing.lineItems);
  const paidAt = input.paidAt ?? new Date().toISOString();
  const alreadyPaid = existing.paidAmount ?? 0;
  const outstanding = Math.max(0, totals.totalAmount - alreadyPaid);
  const paidAmount = alreadyPaid + (input.paidAmount ?? outstanding);
  const status = deriveInvoiceStatusFromPayment(
    totals.totalAmount,
    paidAmount,
    existing.dueDate,
    new Date(paidAt)
  );

  const updated: Invoice = {
    ...existing,
    paymentMethod: input.paymentMethod ?? existing.paymentMethod,
    paidAt,
    paidAmount,
    status,
    updatedAt: new Date().toISOString(),
  };
  return upsertInvoice(userId, updated);
}
