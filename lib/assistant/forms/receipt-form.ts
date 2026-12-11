// lib/assistant/forms/receipt-form.ts
// The receipt form of the assistant (spec 2026-12-07 §2, kind "receipt"): build the
// card from create_receipt's own input, and ONE pure validator used by the card
// (client) and the submit path (server). The rules are the ones create_receipt /
// validateReceiptInput already enforce (lib/receipts/service.ts), nothing new:
// VAT rates are exactly VAT_RATES (lib/invoices/vat.ts), prices are NET, a total is
// GROSS; a total of a VAT-registered company also carries its VAT rate (the NAV daily
// receipt report needs one). No AAM/TAM/FAD here. No DB, no React.
import type { ReceiptFormCardData, ReceiptFormLine, ReceiptFormValues } from "@/lib/assistant/cards";
import type { FormError } from "@/lib/assistant/forms/invoice-form";
import { isCurrencyCode } from "@/lib/currency/currencies";
import { createId } from "@/lib/id";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import { VAT_RATES } from "@/lib/invoices/vat";
import { calculateLineItemTotals } from "@/lib/receipts/calculations";

/** Same cap as create_receipt's lineItems (maxItems / parse max). */
export const RECEIPT_FORM_MAX_LINES = 30;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The confirm card's summary of a receipt input (shared by create_receipt and the rebuilt card). */
export function receiptSummary(input: {
  currency?: string;
  clientName?: string;
  paymentMethod?: string;
  totalAmount?: number;
  vatRate?: number;
  lineItems?: { description: string; quantity: number; unitPrice: number; vatRate: number }[];
}) {
  const hasLines = !!input.lineItems && input.lineItems.length > 0;
  const gross = hasLines ? round2(calculateLineItemTotals(input.lineItems!).grossTotal) : (input.totalAmount as number);
  return {
    clientName: input.clientName,
    gross,
    currency: input.currency ?? "HUF",
    willSubmitToNav: false,
    ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
    ...(hasLines ? { lines: input.lineItems!.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, vatRate: l.vatRate })) } : {}),
    ...(!hasLines && input.vatRate !== undefined ? { vatRate: input.vatRate } : {}),
  };
}

const isNum = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

export function validateReceiptForm(values: ReceiptFormValues): FormError[] {
  const out: FormError[] = [];
  if (values.mode === "total") {
    const n = values.totalAmount;
    if (n === null || n === undefined) out.push({ path: "totalAmount", code: "required" });
    else if (!Number.isFinite(n)) out.push({ path: "totalAmount", code: "invalid" });
    else if (n <= 0) out.push({ path: "totalAmount", code: "mustBePositive" });
    // Asked only of a VAT-registered company (the key is then present, see ReceiptFormValues).
    if ("vatRate" in values) {
      const r = values.vatRate;
      if (r === null || r === undefined) out.push({ path: "vatRate", code: "required" });
      else if (!(VAT_RATES as number[]).includes(r)) out.push({ path: "vatRate", code: "notAllowed" });
    }
  } else {
    const rows = values.lineItems;
    if (rows.length === 0) out.push({ path: "lineItems", code: "required" });
    else if (rows.length > RECEIPT_FORM_MAX_LINES) out.push({ path: "lineItems", code: "tooMany" });
    rows.forEach((r, i) => {
      const at = (f: string) => `lineItems[${i}].${f}`;
      const desc = (r.description ?? "").trim();
      if (!desc) out.push({ path: at("description"), code: "required" });
      else if (desc.length > 200) out.push({ path: at("description"), code: "tooLong" });
      if (r.quantity === null || r.quantity === undefined) out.push({ path: at("quantity"), code: "required" });
      else if (!Number.isFinite(r.quantity)) out.push({ path: at("quantity"), code: "invalid" });
      else if (r.quantity <= 0) out.push({ path: at("quantity"), code: "mustBePositive" });
      if ((r.unit ?? "").trim().length > 20) out.push({ path: at("unit"), code: "tooLong" });
      if (r.unitPrice === null || r.unitPrice === undefined) out.push({ path: at("unitPrice"), code: "required" });
      else if (!Number.isFinite(r.unitPrice)) out.push({ path: at("unitPrice"), code: "invalid" });
      else if (r.unitPrice < 0) out.push({ path: at("unitPrice"), code: "negative" });
      if (r.vatRate === null || r.vatRate === undefined) out.push({ path: at("vatRate"), code: "required" });
      else if (!(VAT_RATES as number[]).includes(r.vatRate)) out.push({ path: at("vatRate"), code: "notAllowed" });
    });
  }
  if (!(PAYMENT_METHODS as string[]).includes(values.paymentMethod)) out.push({ path: "paymentMethod", code: "notAllowed" });
  if (!isCurrencyCode(values.currency)) out.push({ path: "currency", code: "invalid" });
  // HUF only: the NAV daily receipt report has no exchange rate for a receipt.
  else if (values.currency !== "HUF") out.push({ path: "currency", code: "notAllowed" });
  if ((values.clientName ?? "").trim().length > 100) out.push({ path: "clientName", code: "tooLong" });
  return out;
}

/** Gross total the receipt will show (the tool's own calculation), or null while the values are incomplete. */
export function receiptFormGross(values: ReceiptFormValues): number | null {
  if (values.mode === "total") return isNum(values.totalAmount) ? values.totalAmount : null;
  if (values.lineItems.length === 0) return null;
  const items = [];
  for (const l of values.lineItems) {
    if (!isNum(l.quantity) || !isNum(l.unitPrice) || !isNum(l.vatRate)) return null;
    items.push({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, vatRate: l.vatRate });
  }
  return round2(calculateLineItemTotals(items).grossTotal);
}

export type ReceiptFormPrefill = {
  clientName?: string;
  currency?: string;
  paymentMethod?: ReceiptFormValues["paymentMethod"];
  totalAmount?: number;
  vatRate?: number;
  lineItems?: { description: string; quantity: number; unitPrice: number; vatRate: number; unit?: string }[];
};

/** The form card for a receipt that has neither a total nor items. `missing` = the error paths (focus order). */
export function buildReceiptForm(input: ReceiptFormPrefill, opts: { askVatRate?: boolean } = {}): ReceiptFormCardData {
  const hasLines = !!input.lineItems && input.lineItems.length > 0;
  // Receipts are HUF only (see validateReceiptForm), whatever the model asked for.
  const currency = "HUF";
  const clientName = input.clientName?.trim();
  const values: ReceiptFormValues = {
    mode: hasLines ? "lines" : "total",
    lineItems: hasLines ? input.lineItems!.map((l): ReceiptFormLine => ({ description: l.description, quantity: l.quantity, unit: l.unit ?? "db", unitPrice: l.unitPrice, vatRate: l.vatRate })) : [],
    totalAmount: !hasLines && input.totalAmount !== undefined ? input.totalAmount : null,
    ...(opts.askVatRate ? { vatRate: input.vatRate ?? null } : {}),
    paymentMethod: input.paymentMethod ?? "cash",
    currency,
    ...(clientName ? { clientName } : {}),
  };
  return { type: "form", kind: "receipt", formId: createId(), values, missing: validateReceiptForm(values).map((e) => e.path), options: { currencies: ["HUF"] } };
}

// ---------------------------------------------------------------------------
// Strict shape check for the submit route: unknown keys are refused.
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const numOrNull = (v: unknown) => v === null || typeof v === "number";
const KEYS = ["mode", "lineItems", "totalAmount", "vatRate", "paymentMethod", "currency", "clientName"];
const LINE_KEYS = ["description", "quantity", "unit", "unitPrice", "vatRate"];

export function strictParseReceiptFormValues(raw: unknown): { ok: true; value: ReceiptFormValues } | { ok: false } {
  if (!isObj(raw) || !Object.keys(raw).every((k) => KEYS.includes(k))) return { ok: false };
  if (raw.mode !== "lines" && raw.mode !== "total") return { ok: false };
  if (!Array.isArray(raw.lineItems) || raw.lineItems.length > 100) return { ok: false };
  for (const l of raw.lineItems) {
    if (!isObj(l) || !Object.keys(l).every((k) => LINE_KEYS.includes(k))) return { ok: false };
    if (typeof l.description !== "string" || l.description.length > 1000 || typeof l.unit !== "string" || l.unit.length > 100) return { ok: false };
    if (!numOrNull(l.quantity) || !numOrNull(l.unitPrice) || !numOrNull(l.vatRate)) return { ok: false };
  }
  if (!numOrNull(raw.totalAmount)) return { ok: false };
  if (raw.vatRate !== undefined && !numOrNull(raw.vatRate)) return { ok: false };
  if (typeof raw.paymentMethod !== "string" || typeof raw.currency !== "string" || raw.currency.length > 10) return { ok: false };
  if (raw.clientName !== undefined && !(typeof raw.clientName === "string" && raw.clientName.length <= 300)) return { ok: false };
  return { ok: true, value: raw as unknown as ReceiptFormValues };
}
