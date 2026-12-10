// lib/receipts/service.ts
import { track } from "@/lib/analytics/track";
import { isCurrencyCode } from "@/lib/currency/currencies";
import { isDocumentLanguage, type DocumentLanguage } from "@/lib/companies/billing-settings";
import { and, between, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { receipt, receiptLineItem } from "@/db/schema";
import { assertCanIssueDocument } from "@/lib/billing/enforce";
import { runInTransaction } from "@/db/transaction";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createId, createSecureToken } from "@/lib/id";
import {
  calculateLineItemTotals,
  RECEIPT_VAT_CATEGORIES,
  type ReceiptLineItemCalcInput,
  type ReceiptVatCategory,
  type VatBreakdownEntry,
} from "@/lib/receipts/calculations";
import { allocateReceiptNumber } from "@/lib/receipts/numbers";
import { buildReceiptQrUrl } from "@/lib/receipts/qr-payload";
import { HU_VAT_RATES, type PublicReceiptView, type ReceiptCurrency } from "@/lib/receipts/types";
import { formatPartyAddress } from "@/lib/invoices/document-labels";

export type { VatBreakdownEntry } from "@/lib/receipts/calculations";
export { calculateLineItemTotals } from "@/lib/receipts/calculations";

export type ReceiptLineItemInput = ReceiptLineItemCalcInput;

export type ReceiptInput = {
  /** Language the receipt is issued in (hu/en shown today). */
  language?: DocumentLanguage;
  receiptNumber?: string;
  clientName?: string;
  totalAmount?: number;
  /**
   * Simple (total-only) mode: the tax rate of totalAmount. Stored as one line
   * so the NAV daily report can file the gross under its rate. Omitted = no
   * line (fine for an AAM company; a VAT-registered company's day is then
   * blocked, see lib/receipts/daily-report.ts).
   */
  vatRate?: number;
  currency?: ReceiptCurrency;
  paymentMethod?: string;
  lineItems?: ReceiptLineItemInput[];
};

export type ReceiptLineItemRecord = {
  id: string;
  receiptId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  unit: string;
  /** "TAM" = tárgyi adómentes; null = a plain rate line. */
  vatCategory: ReceiptVatCategory | null;
  sortOrder: number;
};

export type ReceiptRecord = {
  id: string;
  userId: string;
  receiptNumber: string;
  clientName?: string;
  totalAmount: number;
  currency: ReceiptCurrency;
  paymentMethod: string;
  language?: DocumentLanguage;
  qrToken: string;
  qrUrl: string;
  navSubmitted: boolean;
  /** On a sztornó receipt: id of the receipt it cancels. */
  stornoOfReceiptId: string | null;
  /** On a cancelled receipt: when it was cancelled. */
  cancelledAt: string | null;
  /** On a cancelled receipt: id of the sztornó receipt that cancels it. */
  cancelledByReceiptId: string | null;
  lineItems: ReceiptLineItemRecord[];
  issuedAt: string;
  createdAt: string;
  updatedAt: string;
};

function mapRow(
  row: typeof receipt.$inferSelect,
  items: (typeof receiptLineItem.$inferSelect)[] = []
): ReceiptRecord {
  return {
    id: row.id,
    userId: row.userId,
    receiptNumber: row.receiptNumber,
    clientName: row.clientName ?? undefined,
    totalAmount: Number(row.totalAmount),
    currency: row.currency as ReceiptCurrency,
    paymentMethod: row.paymentMethod ?? "cash",
    language: isDocumentLanguage(row.language) ? row.language : undefined,
    qrToken: row.qrToken,
    qrUrl: buildReceiptQrUrl(row.qrToken),
    navSubmitted: row.navSubmitted,
    stornoOfReceiptId: row.stornoOfReceiptId ?? null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelledByReceiptId: row.cancelledByReceiptId ?? null,
    lineItems: items.map((li) => ({
      id: li.id,
      receiptId: li.receiptId,
      description: li.description,
      quantity: Number(li.quantity),
      unitPrice: Number(li.unitPrice),
      vatRate: li.vatRate,
      unit: li.unit ?? "db",
      vatCategory: li.vatCategory === "TAM" ? "TAM" : null,
      sortOrder: li.sortOrder,
    })),
    issuedAt: row.issuedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function validateReceiptInput(input: Partial<ReceiptInput>): string | null {
  const hasLineItems = input.lineItems && input.lineItems.length > 0;

  if (!hasLineItems && (input.totalAmount === undefined || input.totalAmount === null)) {
    return "totalAmount or lineItems required.";
  }
  if (input.totalAmount !== undefined) {
    if (typeof input.totalAmount !== "number" || Number.isNaN(input.totalAmount)) {
      return "totalAmount must be a number.";
    }
    if (input.totalAmount <= 0 && !hasLineItems) {
      return "totalAmount must be greater than zero.";
    }
  }
  if (input.vatRate !== undefined && !(HU_VAT_RATES as readonly number[]).includes(input.vatRate)) {
    return `vatRate must be one of ${HU_VAT_RATES.join(", ")}.`;
  }
  if (input.currency && !isCurrencyCode(input.currency)) {
    return "currency must be a three-letter ISO code (HUF, EUR, USD, GBP, …).";
  }
  // The NAV daily receipt report needs each foreign-currency day with the
  // applied exchange rate, which a receipt does not record: HUF only.
  if (input.currency && input.currency !== "HUF") {
    return "Receipts can only be issued in HUF.";
  }
  if (input.receiptNumber !== undefined && !input.receiptNumber.trim()) {
    return "receiptNumber cannot be empty.";
  }
  if (hasLineItems) {
    for (const item of input.lineItems!) {
      if (!item.description?.trim()) return "Line item description is required.";
      if (item.quantity <= 0) return "Line item quantity must be positive.";
      if (item.unitPrice < 0) return "Line item unit price cannot be negative.";
      if (item.vatCategory !== undefined && item.vatCategory !== null) {
        if (!(RECEIPT_VAT_CATEGORIES as readonly string[]).includes(item.vatCategory)) {
          return `Line item vatCategory must be one of ${RECEIPT_VAT_CATEGORIES.join(", ")}.`;
        }
        if (item.vatCategory === "TAM" && item.vatRate !== 0) return "A TAM (tárgyi adómentes) line must be 0%.";
      }
    }
  }
  return null;
}

export async function listReceipts(userId: string): Promise<ReceiptRecord[]> {
  const rows = await db
    .select()
    .from(receipt)
    .where(eq(receipt.userId, userId))
    .orderBy(desc(receipt.issuedAt));

  const receiptIds = rows.map((r) => r.id);
  const allItems =
    receiptIds.length > 0
      ? await db
          .select()
          .from(receiptLineItem)
          .where(inArray(receiptLineItem.receiptId, receiptIds))
      : [];

  const itemsByReceipt = new Map<string, (typeof receiptLineItem.$inferSelect)[]>();
  for (const item of allItems) {
    const list = itemsByReceipt.get(item.receiptId) ?? [];
    list.push(item);
    itemsByReceipt.set(item.receiptId, list);
  }

  return rows.map((r) => mapRow(r, itemsByReceipt.get(r.id) ?? []));
}

async function receiptNumberInUse(
  userId: string,
  num: string,
  excludeId?: string
): Promise<boolean> {
  const rows = await db
    .select({ id: receipt.id })
    .from(receipt)
    .where(and(eq(receipt.userId, userId), eq(receipt.receiptNumber, num)));
  if (excludeId) {
    return rows.some((row) => row.id !== excludeId);
  }
  return rows.length > 0;
}

export type CreateReceiptOptions = {
  /** "storno" is exempt from the plan limit, but only with a verified referencedDocumentId. */
  documentType?: "receipt" | "storno";
  referencedDocumentId?: string;
};

/** One line holding a simple-mode receipt's gross: net = gross / (1 + rate), to the fillér. */
function simpleModeLine(gross: number, vatRate: number, language?: DocumentLanguage): ReceiptLineItemInput {
  const net = Math.round((gross / (1 + vatRate / 100) + Number.EPSILON) * 100) / 100;
  return {
    description: !language || language === "hu" ? "Összeg" : "Amount",
    quantity: 1,
    unitPrice: net,
    vatRate,
    unit: "db",
  };
}

export async function createReceipt(
  userId: string,
  input: ReceiptInput,
  options: CreateReceiptOptions = {}
): Promise<ReceiptRecord> {
  const validationError = validateReceiptInput(input);
  if (validationError) {
    throw new Error(validationError);
  }

  // A caller-supplied number is checked up front; a generated one is
  // allocated from document_sequence inside the insert transaction below.
  const manualNumber = input.receiptNumber?.trim() || null;
  if (manualNumber && (await receiptNumberInUse(userId, manualNumber))) {
    throw new Error("Receipt number already exists for this account.");
  }

  let typedGross: number | undefined;
  if ((!input.lineItems || input.lineItems.length === 0) && input.vatRate !== undefined) {
    typedGross = input.totalAmount!;
    input = { ...input, lineItems: [simpleModeLine(typedGross, input.vatRate, input.language)] };
  }
  const hasLineItems = input.lineItems && input.lineItems.length > 0;
  let totalAmount: number;
  if (hasLineItems) {
    const totals = calculateLineItemTotals(input.lineItems!);
    totalAmount = typedGross ?? totals.grossTotal;
  } else {
    totalAmount = input.totalAmount!;
  }

  const now = new Date();
  const id = createId();
  // A CSPRNG token, not createId() — this is handed to an unauthenticated
  // party (printed on a receipt as a QR code) and looked up with no auth
  // by getPublicReceiptByToken(); createId()'s Date.now()+Math.random() is
  // guessable enough to be brute-forced against an unthrottled endpoint.
  const qrToken = createSecureToken();

  const documentType = options.documentType ?? "receipt";
  const write = async (executor: Pick<typeof db, "insert">, receiptNum: string) => {
  const [row] = await executor
    .insert(receipt)
    .values({
      id,
      userId,
      receiptNumber: receiptNum,
      clientName: input.clientName?.trim() || null,
      totalAmount: String(totalAmount),
      currency: input.currency ?? "HUF",
      paymentMethod: input.paymentMethod ?? "cash",
      // Áfa tv. 178. § (4): a nyugta is Hungarian-only; input.language is ignored.
      language: "hu",
      qrToken,
      issuedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  let items: (typeof receiptLineItem.$inferSelect)[] = [];
  if (hasLineItems) {
    items = await executor
      .insert(receiptLineItem)
      .values(
        input.lineItems!.map((li, idx) => ({
          id: createId(),
          receiptId: id,
          description: li.description.trim(),
          quantity: String(li.quantity),
          unitPrice: String(li.unitPrice),
          vatRate: li.vatRate,
          unit: li.unit ?? "db",
          vatCategory: li.vatCategory ?? null,
          sortOrder: idx,
          createdAt: now,
          updatedAt: now,
        }))
      )
      .returning();
  }

  return mapRow(row, items);
  };

  // One transaction for: plan-limit check (no-op unless
  // BILLING_ENFORCEMENT_ENABLED; when enforced it locks the account so
  // concurrent issues cannot overshoot the limit), number allocation (the
  // document_sequence row lock serializes concurrent issues, so two receipts
  // can never get the same number) and the insert (a failure rolls the
  // number back, so the series stays gapless).
  const saved = await runInTransaction(async (tx) => {
    await assertCanIssueDocument(userId, documentType, {
      tx: tx as never,
      referencedDocumentId: options.referencedDocumentId,
    });
    const receiptNum = manualNumber ?? (await allocateReceiptNumber(userId, now, tx));
    return write(tx as never, receiptNum);
  });
  await track("receipt_issued", { userId, entityId: saved.id });
  return saved;
}

export async function getReceiptById(
  userId: string,
  receiptId: string
): Promise<ReceiptRecord | null> {
  const [row] = await db
    .select()
    .from(receipt)
    .where(and(eq(receipt.id, receiptId), eq(receipt.userId, userId)));
  if (!row) return null;

  const items = await db
    .select()
    .from(receiptLineItem)
    .where(eq(receiptLineItem.receiptId, receiptId));

  return mapRow(row, items);
}

export async function getPublicReceiptByToken(
  token: string
): Promise<PublicReceiptView | null> {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const [row] = await db.select().from(receipt).where(eq(receipt.qrToken, trimmed));
  if (!row) return null;

  const company = await getCompanyByUserId(row.userId);

  return {
    receiptNumber: row.receiptNumber,
    clientName: row.clientName,
    totalAmount: Number(row.totalAmount),
    currency: row.currency as ReceiptCurrency,
    issuedAt: row.issuedAt.toISOString(),
    issuerName: company?.name ?? "InvoHub merchant",
    issuerTaxNumber: company?.taxNumber?.trim() || null,
    issuerAddress: company ? formatPartyAddress(company) || null : null,
    language: isDocumentLanguage(row.language) ? row.language : undefined,
    verified: true,
  };
}

export async function getReceiptsByDateRange(
  userId: string,
  dateFrom: Date,
  dateTo: Date
): Promise<ReceiptRecord[]> {
  const rows = await db
    .select()
    .from(receipt)
    .where(
      and(
        eq(receipt.userId, userId),
        between(receipt.issuedAt, dateFrom, dateTo)
      )
    )
    .orderBy(receipt.issuedAt);

  const receiptIds = rows.map((r) => r.id);
  if (receiptIds.length === 0) return [];

  const allItems = await db
    .select()
    .from(receiptLineItem)
    .where(eq(receiptLineItem.receiptId, receiptIds[0]));

  for (let i = 1; i < receiptIds.length; i++) {
    const moreItems = await db
      .select()
      .from(receiptLineItem)
      .where(eq(receiptLineItem.receiptId, receiptIds[i]));
    allItems.push(...moreItems);
  }

  const itemsByReceipt = new Map<string, (typeof receiptLineItem.$inferSelect)[]>();
  for (const item of allItems) {
    const list = itemsByReceipt.get(item.receiptId) ?? [];
    list.push(item);
    itemsByReceipt.set(item.receiptId, list);
  }

  return rows.map((r) => mapRow(r, itemsByReceipt.get(r.id) ?? []));
}

export type VatAggregationResult = {
  reportDate: string;
  receiptCount: number;
  startReceiptNumber: string | null;
  endReceiptNumber: string | null;
  vatBreakdown: VatBreakdownEntry[];
};

/**
 * Aggregates a user's receipts issued inside `[start, end]` (inclusive
 * instants) and labels the result with `reportDate`. The caller controls
 * both the boundaries and the label, so it works equally for the server's
 * local calendar day (`getDailyVatAggregation`) and for an explicit
 * Europe/Budapest calendar day (`budapestDayRange`, used by the NAV
 * receipt-report cron).
 */
export async function getVatAggregationForRange(
  userId: string,
  start: Date,
  end: Date,
  reportDate: string
): Promise<VatAggregationResult> {
  const receipts = await getReceiptsByDateRange(userId, start, end);

  const allLineItems = receipts.flatMap((r) => r.lineItems);
  const totals = calculateLineItemTotals(
    allLineItems.map((li) => ({
      description: li.description,
      quantity: li.quantity,
      unitPrice: li.unitPrice,
      vatRate: li.vatRate,
    }))
  );

  const sorted = receipts.sort((a, b) => a.receiptNumber.localeCompare(b.receiptNumber));

  return {
    reportDate,
    receiptCount: receipts.length,
    startReceiptNumber: sorted[0]?.receiptNumber ?? null,
    endReceiptNumber: sorted[sorted.length - 1]?.receiptNumber ?? null,
    vatBreakdown: totals.vatBreakdown,
  };
}

export async function getDailyVatAggregation(
  userId: string,
  date: Date
): Promise<VatAggregationResult> {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  return getVatAggregationForRange(userId, dayStart, dayEnd, dayStart.toISOString().slice(0, 10));
}

/**
 * Flips `navSubmitted` to true, in one bulk update, for every receipt of
 * `userId` issued inside `[start, end]` — what flips the "Beküldve" badge
 * the EV sees after a successful NAV receipt-report submission for that
 * day, and what stops the manual submit route offering a second
 * submission of a day the cron already reported.
 */
export async function markReceiptsSubmittedForRange(
  userId: string,
  start: Date,
  end: Date,
  /** Only receipts in this currency — a day's report covers one currency
   * group, and the groups that were refused must not read as submitted. */
  currency?: string
): Promise<void> {
  const conditions = [eq(receipt.userId, userId), between(receipt.issuedAt, start, end)];
  if (currency) conditions.push(eq(receipt.currency, currency));
  await db
    .update(receipt)
    .set({ navSubmitted: true, updatedAt: new Date() })
    .where(and(...conditions));
}

export type StornoReceiptResult =
  | { ok: true; receipt: ReceiptRecord; original: ReceiptRecord }
  | { ok: false; reason: "not_found" | "already_cancelled" | "is_storno" };

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "23505";
}

/**
 * Cancels an issued receipt (nyugta sztornó): inserts a NEW receipt with its
 * own number from the same strict sequence, whose lines are negated copies of
 * the original's (so the two net to zero), then flags the original cancelled.
 * The original is never deleted or renumbered. A receipt can be cancelled
 * once (also enforced by a unique index on storno_of_receipt_id), and a
 * sztornó cannot itself be cancelled. Scoped to `userId` like every receipt
 * read — another account's receipt is "not_found".
 */
export async function stornoReceipt(
  userId: string,
  receiptId: string
): Promise<StornoReceiptResult> {
  const original = await getReceiptById(userId, receiptId);
  if (!original) return { ok: false, reason: "not_found" };
  if (original.stornoOfReceiptId) return { ok: false, reason: "is_storno" };
  if (original.cancelledAt || original.cancelledByReceiptId) {
    return { ok: false, reason: "already_cancelled" };
  }

  const now = new Date();
  const id = createId();
  const totalAmount = -original.totalAmount;

  // Same strict, gapless sequence as every other receipt: the number is
  // allocated under the document_sequence row lock and rolled back with the
  // insert if anything below fails (no plan-limit check: a cancellation must
  // always be possible).
  let row: typeof receipt.$inferSelect;
  let items: (typeof receiptLineItem.$inferSelect)[] = [];
  try {
    ({ row, items } = await runInTransaction(async (tx) => {
      const t = tx as unknown as typeof db;
      const receiptNum = await allocateReceiptNumber(userId, now, tx);
      const [inserted] = await t
        .insert(receipt)
        .values({
          id,
          userId,
          receiptNumber: receiptNum,
          clientName: original.clientName ?? null,
          totalAmount: String(totalAmount),
          currency: original.currency,
          paymentMethod: original.paymentMethod,
          language: original.language ?? null,
          qrToken: createSecureToken(),
          stornoOfReceiptId: original.id,
          issuedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const insertedItems =
        original.lineItems.length > 0
          ? await t
              .insert(receiptLineItem)
              .values(
                original.lineItems.map((li, idx) => ({
                  id: createId(),
                  receiptId: id,
                  description: li.description,
                  quantity: String(-li.quantity),
                  unitPrice: String(li.unitPrice),
                  vatRate: li.vatRate,
                  unit: li.unit,
                  vatCategory: li.vatCategory,
                  sortOrder: idx,
                  createdAt: now,
                  updatedAt: now,
                }))
              )
              .returning()
          : [];
      await t
        .update(receipt)
        .set({ cancelledAt: now, cancelledByReceiptId: id, updatedAt: now })
        .where(and(eq(receipt.id, original.id), eq(receipt.userId, userId)));
      return { row: inserted, items: insertedItems };
    }));
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, reason: "already_cancelled" };
    throw e;
  }

  return {
    ok: true,
    receipt: mapRow(row, items),
    original: {
      ...original,
      cancelledAt: now.toISOString(),
      cancelledByReceiptId: id,
    },
  };
}
