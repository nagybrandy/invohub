// lib/invoices/advance-store.ts
// DB reads behind the végszámla flow. The SQL only narrows by account and
// ids; what counts as a "live deduction" or an "open advance" is decided in JS
// (so it is unit-testable against a mocked @/db) and is always scoped to the
// caller's userId — another account's advances are never visible.
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { invoice, invoiceLineItem } from "@/db/schema";
import { checkAdvanceDeductible } from "@/lib/invoices/advance-deduction";
import { mapInvoiceFromDb } from "@/lib/invoices/mappers";
import type { Invoice } from "@/lib/invoices/types";

/**
 * Of `advanceIds`, those that a LIVE final invoice already deducts: a plain
 * `invoice` document (draft or issued) that is not cancelled, other than
 * `exceptInvoiceId` (the one being saved). A stornoed final invoice is
 * cancelled, so its advances become deductible again; the storno document
 * itself mirrors the deduction lines but is not a deduction.
 */
export async function findDeductedAdvanceIds(
  userId: string,
  advanceIds: string[],
  exceptInvoiceId?: string,
  /** The write transaction when called from a save (reads its own locks); the bare client otherwise. */
  executor: Pick<typeof db, "select"> = db
): Promise<Set<string>> {
  if (advanceIds.length === 0) return new Set();
  const rows = await executor
    .select({
      advanceInvoiceId: invoiceLineItem.advanceInvoiceId,
      invoiceId: invoice.id,
      documentType: invoice.documentType,
      status: invoice.status,
    })
    .from(invoiceLineItem)
    .innerJoin(invoice, eq(invoiceLineItem.invoiceId, invoice.id))
    .where(and(eq(invoice.userId, userId), inArray(invoiceLineItem.advanceInvoiceId, advanceIds)));

  const deducted = new Set<string>();
  for (const row of rows) {
    if (!row.advanceInvoiceId) continue;
    if (row.documentType !== "invoice") continue;
    if (row.status === "cancelled") continue;
    if (row.invoiceId === exceptInvoiceId) continue;
    deducted.add(row.advanceInvoiceId);
  }
  return deducted;
}

/**
 * Issued előlegszámlák of this partner/currency that no live final invoice
 * deducts yet ("nyitott előlegszámla"), oldest first. `exceptInvoiceId` is the
 * final invoice being edited, whose own deductions do not hide an advance.
 */
export async function listOpenAdvances(
  userId: string,
  target: { clientId?: string; clientName: string; clientTaxNumber?: string; currency: string },
  exceptInvoiceId?: string
): Promise<Invoice[]> {
  const rows = await db
    .select()
    .from(invoice)
    .where(
      and(
        eq(invoice.userId, userId),
        eq(invoice.documentType, "advance"),
        eq(invoice.currency, target.currency),
        ne(invoice.status, "draft"),
        ne(invoice.status, "cancelled")
      )
    );
  if (rows.length === 0) return [];

  const lineRows = await db
    .select()
    .from(invoiceLineItem)
    .where(inArray(invoiceLineItem.invoiceId, rows.map((row) => row.id)));

  const candidates = rows
    .map((row) =>
      mapInvoiceFromDb(
        row,
        lineRows.filter((line) => line.invoiceId === row.id)
      )
    )
    .filter((advance) => checkAdvanceDeductible(advance, target).ok)
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber));
  if (candidates.length === 0) return [];

  const deducted = await findDeductedAdvanceIds(
    userId,
    candidates.map((advance) => advance.id),
    exceptInvoiceId
  );
  return candidates.filter((advance) => !deducted.has(advance.id));
}
