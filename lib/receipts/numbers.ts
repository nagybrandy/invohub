// lib/receipts/numbers.ts
// Receipt (nyugta) numbering: NYG-<year>-<seq>, one gapless series per user
// per Hungarian calendar year.
//
// Two bugs this replaces (generateReceiptNumber over listReceipts()):
// - Concurrent issues read the same "max so far" and got the same number.
//   The counter now lives in document_sequence (docType "receipt") and is
//   bumped with one INSERT … ON CONFLICT DO UPDATE … RETURNING inside the
//   receipt's own transaction, so the row lock serializes concurrent issues
//   and a rolled-back issue frees its number (same pattern as invoices, see
//   lib/invoices/numbering.ts and docs/decisions/2026-09-22-atomic-invoice-numbering.md).
// - The year came from the server clock (UTC on Vercel), so between 00:00 and
//   01:00 (02:00 in summer, not that it matters on Jan 1) Budapest time a
//   receipt still got last year's prefix. The year is now the Europe/Budapest
//   calendar year of the issue instant.
//
// Receipts issued before this change have no sequence row. The first
// allocation of a year therefore seeds the counter from the highest
// NYG-<year>-N already stored, and every later bump takes
// GREATEST(counter + 1, stored max + 1), so a manually typed number in the
// series can never be handed out again either.
import { and, eq, like, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { documentSequence, receipt } from "@/db/schema";
import { budapestDateKey } from "@/lib/dates/budapest";

export const RECEIPT_SEQUENCE_DOC_TYPE = "receipt";

/** Europe/Budapest calendar year that `instant` falls in. */
export function receiptNumberYear(instant: Date): number {
  return Number(budapestDateKey(instant).slice(0, 4));
}

export function receiptNumberPrefix(year: number): string {
  return `NYG-${year}-`;
}

export function formatReceiptNumber(year: number, seq: number): string {
  return `${receiptNumberPrefix(year)}${String(seq).padStart(3, "0")}`;
}

/** Highest counter among `numbers` in the NYG-<year>- series (0 if none). */
export function maxReceiptSeq(numbers: string[], year: number): number {
  const prefix = receiptNumberPrefix(year);
  return numbers.reduce((max, num) => {
    if (!num.startsWith(prefix)) return max;
    const rest = num.slice(prefix.length);
    if (!/^\d+$/.test(rest)) return max;
    const seq = Number.parseInt(rest, 10);
    return seq > max ? seq : max;
  }, 0);
}

/** The `tx` from runInTransaction (or any drizzle Pg database). */
export type ReceiptNumberExecutor = Pick<
  PgDatabase<PgQueryResultHKT, any, any>,
  "select" | "insert"
>;

/**
 * Allocates the next receipt number for `userId` in the Budapest year of
 * `issuedAt`. Call it with the transaction that inserts the receipt, so the
 * sequence row stays locked until COMMIT and rolls back with the receipt.
 */
export async function allocateReceiptNumber(
  userId: string,
  issuedAt: Date,
  executor: ReceiptNumberExecutor
): Promise<string> {
  const year = receiptNumberYear(issuedAt);
  const stored = await executor
    .select({ receiptNumber: receipt.receiptNumber })
    .from(receipt)
    .where(and(eq(receipt.userId, userId), like(receipt.receiptNumber, `${receiptNumberPrefix(year)}%`)));
  const floor = maxReceiptSeq(
    stored.map((row) => row.receiptNumber),
    year
  ) + 1;

  const [row] = await executor
    .insert(documentSequence)
    .values({ userId, docType: RECEIPT_SEQUENCE_DOC_TYPE, year, lastNumber: floor })
    .onConflictDoUpdate({
      target: [documentSequence.userId, documentSequence.docType, documentSequence.year],
      set: {
        lastNumber: sql`GREATEST(${documentSequence.lastNumber} + 1, ${floor})`,
        updatedAt: new Date(),
      },
    })
    .returning({ lastNumber: documentSequence.lastNumber });

  if (!row) {
    throw new Error("Failed to allocate the next receipt number.");
  }
  return formatReceiptNumber(year, row.lastNumber);
}

/**
 * Sort order of receipt numbers within a series: digit runs compare as
 * numbers, so NYG-2026-999 comes before NYG-2026-1000 (a plain string sort
 * puts "1000" first once the 3-digit padding runs out). Used wherever the
 * NAV daily report needs the day's first receipt number (serialNumber).
 */
export function compareReceiptNumbers(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}
