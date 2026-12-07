// lib/assistant/forms/invoice-form.ts
// The invoice form of the assistant: constants, number parsing, VAT mapping and
// ONE pure validator used by the card (client) and POST /api/assistant/form
// (server), so both sides refuse the same input with the same {path, code}.
// No DB, no React: safe to import anywhere.
import type { FormPartner, InvoiceFormOptions, InvoiceFormValues, VatCode } from "@/lib/assistant/cards";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import type { VatCategory, VatRate } from "@/lib/invoices/types";

/**
 * The VAT options the form offers, in display order. Owner confirmed (2026-12-07,
 * spec §8 q3): TAM and FAD (fordított adózás) stay in the list next to the rates
 * and AAM. This is the ONE place to trim it; everything else derives from it.
 */
export const FORM_VAT_OPTIONS: VatCode[] = ["27", "18", "5", "0", "AAM", "TAM", "FAD"];
export const FORM_CURRENCIES = ["HUF", "EUR", "USD", "GBP"];
export const FORM_UNITS = ["db", "óra", "nap", "hó", "km", "kg"];
export const INVOICE_FORM_MAX_LINES = 30;
export const FORM_FALLBACK_TERM_DAYS = 8;

export type FormError = { path: string; code: string };

/** The options a form is built and validated with. `vatExempt` companies are locked to AAM. */
export function invoiceFormContext(company: { vatExempt?: boolean | null } | null | undefined): InvoiceFormOptions {
  const locked = company?.vatExempt === true;
  return {
    vat: locked ? ["AAM"] : [...FORM_VAT_OPTIONS],
    ...(locked ? { vatLocked: "AAM" as const } : {}),
    currencies: [...FORM_CURRENCIES],
    units: [...FORM_UNITS],
  };
}

/** "15 000" -> 15000, "1,5" -> 1.5. Anything else (empty, text, exponent) -> null. */
export function parseFormNumber(text: string): number | null {
  const cleaned = text.replace(/[\s ]/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function isValidFormTaxNumber(value: string): boolean {
  return /^\d{8}-\d-\d{2}$/.test(value.trim());
}

/** The service-level VAT of a form choice. A category other than "normal" is always 0%. */
export function vatCodeToLine(code: VatCode): { vatRate: VatRate; vatCategory: VatCategory } {
  if (code === "AAM" || code === "TAM" || code === "FAD") return { vatRate: 0, vatCategory: code };
  return { vatRate: Number(code) as VatRate, vatCategory: "normal" };
}

export function isFormDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const blank = (v: string | undefined) => !v || v.trim() === "";

function validatePartner(p: FormPartner, out: FormError[]) {
  if (p.mode === "saved") {
    if (blank(p.clientId)) out.push({ path: "partner", code: "required" });
    return;
  }
  if (p.mode !== "new") {
    out.push({ path: "partner", code: "required" });
    return;
  }
  const name = p.name?.trim() ?? "";
  if (name.length < 2) out.push({ path: "partner.name", code: "required" });
  else if (name.length > 100) out.push({ path: "partner.name", code: "tooLong" });
  if (p.clientType === "company") {
    if (blank(p.taxNumber)) out.push({ path: "partner.taxNumber", code: "required" });
    else if (!isValidFormTaxNumber(p.taxNumber!)) out.push({ path: "partner.taxNumber", code: "invalid" });
    return;
  }
  if (blank(p.zipCode)) out.push({ path: "partner.zipCode", code: "required" });
  else if (p.zipCode!.trim().length > 20) out.push({ path: "partner.zipCode", code: "tooLong" });
  if (blank(p.city)) out.push({ path: "partner.city", code: "required" });
  else if (p.city!.trim().length > 100) out.push({ path: "partner.city", code: "tooLong" });
  if (blank(p.address)) out.push({ path: "partner.address", code: "required" });
  else if (p.address!.trim().length > 200) out.push({ path: "partner.address", code: "tooLong" });
}

export function validateInvoiceForm(values: InvoiceFormValues, options: InvoiceFormOptions): FormError[] {
  const out: FormError[] = [];
  validatePartner(values.partner, out);

  const rows = values.lineItems ?? [];
  if (rows.length === 0) out.push({ path: "lineItems", code: "required" });
  else if (rows.length > INVOICE_FORM_MAX_LINES) out.push({ path: "lineItems", code: "tooMany" });
  rows.slice(0, INVOICE_FORM_MAX_LINES).forEach((r, i) => {
    const at = (field: string) => `lineItems[${i}].${field}`;
    const desc = r.description?.trim() ?? "";
    if (!desc) out.push({ path: at("description"), code: "required" });
    else if (desc.length > 200) out.push({ path: at("description"), code: "tooLong" });
    if (r.quantity === null || r.quantity === undefined) out.push({ path: at("quantity"), code: "required" });
    else if (!Number.isFinite(r.quantity)) out.push({ path: at("quantity"), code: "invalid" });
    else if (r.quantity <= 0) out.push({ path: at("quantity"), code: "mustBePositive" });
    if ((r.unit ?? "").trim().length > 20) out.push({ path: at("unit"), code: "tooLong" });
    if (r.unitPrice === null || r.unitPrice === undefined) out.push({ path: at("unitPrice"), code: "required" });
    else if (!Number.isFinite(r.unitPrice)) out.push({ path: at("unitPrice"), code: "invalid" });
    else if (r.unitPrice < 0) out.push({ path: at("unitPrice"), code: "negative" });
    if (r.vat === null || r.vat === undefined) out.push({ path: at("vat"), code: "required" });
    else if (!options.vat.includes(r.vat)) out.push({ path: at("vat"), code: "notAllowed" });
  });

  const issueOk = isFormDate(values.issueDate);
  const dueOk = isFormDate(values.dueDate);
  if (!issueOk) out.push({ path: "issueDate", code: "invalid" });
  if (!dueOk) out.push({ path: "dueDate", code: "invalid" });
  else if (issueOk && values.dueDate < values.issueDate) out.push({ path: "dueDate", code: "beforeIssue" });

  if (!options.currencies.includes(values.currency)) out.push({ path: "currency", code: "notAllowed" });
  if (!(PAYMENT_METHODS as string[]).includes(values.paymentMethod)) out.push({ path: "paymentMethod", code: "notAllowed" });
  return out;
}

// ---------------------------------------------------------------------------
// Strict shape check for the submit route: unknown keys are refused at every level.
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));
const optStr = (v: unknown) => v === undefined || typeof v === "string";

function shapeOfPartner(p: unknown): boolean {
  if (!isObj(p)) return false;
  switch (p.mode) {
    case "saved":
      return onlyKeys(p, ["mode", "clientId", "name", "detail"]) && typeof p.clientId === "string" && typeof p.name === "string" && optStr(p.detail);
    case "new":
      return (
        onlyKeys(p, ["mode", "clientType", "name", "taxNumber", "zipCode", "city", "address", "country"]) &&
        (p.clientType === "private" || p.clientType === "company") &&
        typeof p.name === "string" &&
        optStr(p.taxNumber) && optStr(p.zipCode) && optStr(p.city) && optStr(p.address) && optStr(p.country)
      );
    case "candidates":
      return onlyKeys(p, ["mode", "options"]) && Array.isArray(p.options);
    case "empty":
      return onlyKeys(p, ["mode"]);
    default:
      return false;
  }
}

const numOrNull = (v: unknown) => v === null || (typeof v === "number" && !Number.isNaN(v));

export function strictParseInvoiceFormValues(raw: unknown): { ok: true; value: InvoiceFormValues } | { ok: false } {
  if (!isObj(raw) || !onlyKeys(raw, ["partner", "lineItems", "issueDate", "dueDate", "paymentMethod", "currency"])) return { ok: false };
  if (!shapeOfPartner(raw.partner)) return { ok: false };
  if (!Array.isArray(raw.lineItems) || raw.lineItems.length > INVOICE_FORM_MAX_LINES + 10) return { ok: false };
  for (const l of raw.lineItems) {
    if (!isObj(l) || !onlyKeys(l, ["description", "quantity", "unit", "unitPrice", "vat"])) return { ok: false };
    if (typeof l.description !== "string" || typeof l.unit !== "string" || !numOrNull(l.quantity) || !numOrNull(l.unitPrice)) return { ok: false };
    if (l.vat !== null && typeof l.vat !== "string") return { ok: false };
  }
  if (typeof raw.issueDate !== "string" || typeof raw.dueDate !== "string" || typeof raw.paymentMethod !== "string" || typeof raw.currency !== "string") {
    return { ok: false };
  }
  return { ok: true, value: raw as unknown as InvoiceFormValues };
}
