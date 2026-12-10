// lib/assistant/forms/invoice-form.ts
// The invoice form of the assistant: constants, number parsing, VAT mapping and
// ONE pure validator used by the card (client) and POST /api/assistant/form
// (server), so both sides refuse the same input with the same {path, code}.
// No DB, no React: safe to import anywhere.
import type { FormPartner, InvoiceFormOptions, InvoiceFormValues, VatCode } from "@/lib/assistant/cards";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import type { VatCategory, VatRate } from "@/lib/invoices/types";
import { buyerHasTaxNumber, isTamActivityId, tamExemptionReason, type TamActivityId } from "@/lib/invoices/vat-choices";

/**
 * The VAT options the form offers, in display order. Owner confirmed (2026-12-07,
 * spec §8 q3): TAM and FAD (fordított adózás) stay in the list next to the rates
 * and AAM. This is the ONE place to trim it; everything else derives from it.
 * "0" was dropped (VAT audit 2026-12-08 #4, owner approved 2026-12-10): a bare
 * 0% line carries no legal basis; a zero-VAT line must pick a treatment
 * (TAM with its activity, FAD, ...) that maps to a NAV exemption reason.
 */
export const FORM_VAT_OPTIONS: VatCode[] = ["27", "18", "5", "AAM", "TAM", "FAD"];
export const FORM_CURRENCIES = ["HUF", "EUR", "USD", "GBP"];
export const FORM_UNITS = ["db", "óra", "nap", "hó", "km", "kg"];
export const INVOICE_FORM_MAX_LINES = 30;
export const FORM_FALLBACK_TERM_DAYS = 8;

export type FormError = { path: string; code: string };

/**
 * The options a form is built and validated with. `vatExempt` companies are locked to AAM;
 * every other company never gets AAM (lib/invoices/vat-choices.ts, [NEEDS SIGN-OFF: tax]).
 */
export function invoiceFormContext(company: { vatExempt?: boolean | null } | null | undefined): InvoiceFormOptions {
  const locked = company?.vatExempt === true;
  return {
    vat: locked ? ["AAM"] : FORM_VAT_OPTIONS.filter((c) => c !== "AAM"),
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

/** Community VAT number of a foreign company: two letters + 2..12 letters/digits (no spaces). */
export function isValidFormEuVatNumber(value: string): boolean {
  return /^[A-Z]{2}[A-Z0-9]{2,12}$/.test(value.replace(/\s/g, "").toUpperCase());
}

export function isValidFormTaxNumber(value: string): boolean {
  return /^\d{8}-\d-\d{2}$/.test(value.trim());
}

/**
 * Whether a new buyer typed into the form has tax data. A saved buyer's record
 * lives on the server: undefined here, checked by the submit route instead.
 */
export function formBuyerHasTaxNumber(p: FormPartner): boolean | undefined {
  if (p.mode !== "new") return undefined;
  if (p.clientType !== "company") return false;
  // Domestic reverse charge: a Hungarian company with a valid tax number only.
  if ((p.country ?? "HU").toUpperCase() !== "HU") return false;
  return buyerHasTaxNumber({ taxNumber: p.taxNumber });
}

/** The service-level VAT of a form choice. A category other than "normal" is always 0%. */
export function vatCodeToLine(
  code: VatCode,
  tamActivity?: TamActivityId
): { vatRate: VatRate; vatCategory: VatCategory; vatExemptionReason?: string } {
  if (code === "TAM") {
    return { vatRate: 0, vatCategory: "TAM", ...(tamActivity ? { vatExemptionReason: tamExemptionReason(tamActivity) } : {}) };
  }
  if (code === "AAM" || code === "FAD") return { vatRate: 0, vatCategory: code };
  return { vatRate: Number(code) as VatRate, vatCategory: "normal" };
}

export function isFormDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Names that read as a company (used to pick the default type of a new buyer / partner). */
export const COMPANY_NAME =
  /\b(kft|bt|zrt|nyrt|kkt|kht|egyesület|alapítvány|ev|e\.v\.|gmbh|ltd|llc|srl|s\.r\.l|s\.a|sa|s\.r\.o|sro|ag|inc)\b\.?/i;

const blank = (v: string | undefined) => !v || v.trim() === "";

/** The fields of a new buyer / new partner; the invoice form and the partner form share one rule set. */
export type NewPartnerFields = {
  clientType: "private" | "company";
  name: string;
  taxNumber?: string;
  euVatNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
};

/** Validates a new buyer / partner; error paths are `${prefix}name`, `${prefix}zipCode` ... */
export function validateNewPartnerFields(p: NewPartnerFields, prefix: string, out: FormError[]) {
  const name = p.name?.trim() ?? "";
  if (name.length < 2) out.push({ path: `${prefix}name`, code: "required" });
  else if (name.length > 100) out.push({ path: `${prefix}name`, code: "tooLong" });
  const country = p.country?.trim() ?? "";
  if (country && !/^[A-Z]{2}$/.test(country.toUpperCase())) out.push({ path: `${prefix}country`, code: "invalid" });
  if (p.clientType === "company") {
    if ((p.country ?? "HU").toUpperCase() === "HU") {
      if (blank(p.taxNumber)) out.push({ path: `${prefix}taxNumber`, code: "required" });
      else if (!isValidFormTaxNumber(p.taxNumber!)) out.push({ path: `${prefix}taxNumber`, code: "invalid" });
    } else if (blank(p.euVatNumber)) out.push({ path: `${prefix}euVatNumber`, code: "required" });
    else if (!isValidFormEuVatNumber(p.euVatNumber!)) out.push({ path: `${prefix}euVatNumber`, code: "invalid" });
    return;
  }
  if (blank(p.zipCode)) out.push({ path: `${prefix}zipCode`, code: "required" });
  else if (p.zipCode!.trim().length > 20) out.push({ path: `${prefix}zipCode`, code: "tooLong" });
  if (blank(p.city)) out.push({ path: `${prefix}city`, code: "required" });
  else if (p.city!.trim().length > 100) out.push({ path: `${prefix}city`, code: "tooLong" });
  if (blank(p.address)) out.push({ path: `${prefix}address`, code: "required" });
  else if (p.address!.trim().length > 200) out.push({ path: `${prefix}address`, code: "tooLong" });
}

function validatePartner(p: FormPartner, out: FormError[]) {
  if (p.mode === "saved") {
    if (blank(p.clientId)) out.push({ path: "partner", code: "required" });
    return;
  }
  if (p.mode !== "new") {
    out.push({ path: "partner", code: "required" });
    return;
  }
  validateNewPartnerFields(p, "partner.", out);
}

/**
 * `buyer.buyerHasTaxNumber` overrides what the form itself knows about the buyer
 * (the submit route passes it for a saved client it has loaded).
 */
export function validateInvoiceForm(
  values: InvoiceFormValues,
  options: InvoiceFormOptions,
  buyer: { buyerHasTaxNumber?: boolean } = {}
): FormError[] {
  const out: FormError[] = [];
  const hasTaxNumber = buyer.buyerHasTaxNumber ?? formBuyerHasTaxNumber(values.partner);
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
    // Reverse charge moves the VAT to the buyer: only a buyer with a tax number can take it.
    else if (r.vat === "FAD" && hasTaxNumber === false) out.push({ path: at("vat"), code: "reverseChargeNeedsTaxNumber" });
    else if (r.vat === "TAM" && !isTamActivityId(r.tamActivity)) out.push({ path: at("tamActivity"), code: "required" });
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
const MAX_STR = 1000;
const str = (v: unknown, max = MAX_STR) => typeof v === "string" && v.length <= max;
const optStr = (v: unknown, max = MAX_STR) => v === undefined || str(v, max);

function shapeOfPartner(p: unknown): boolean {
  if (!isObj(p)) return false;
  switch (p.mode) {
    case "saved":
      return onlyKeys(p, ["mode", "clientId", "name", "detail"]) && str(p.clientId, 100) && str(p.name, 200) && optStr(p.detail, 300);
    case "new":
      return (
        onlyKeys(p, ["mode", "clientType", "name", "taxNumber", "euVatNumber", "zipCode", "city", "address", "country"]) &&
        (p.clientType === "private" || p.clientType === "company") &&
        str(p.name, 200) &&
        optStr(p.taxNumber, 50) && optStr(p.euVatNumber, 50) && optStr(p.zipCode, 50) && optStr(p.city, 200) && optStr(p.address, 300) &&
        (p.country === undefined || (typeof p.country === "string" && /^[A-Z]{2}$/.test(p.country)))
      );
    case "candidates":
      return onlyKeys(p, ["mode", "options"]) && Array.isArray(p.options) && p.options.length <= 20;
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
    if (!isObj(l) || !onlyKeys(l, ["description", "quantity", "unit", "unitPrice", "vat", "tamActivity"])) return { ok: false };
    if (l.tamActivity !== undefined && !str(l.tamActivity, 40)) return { ok: false };
    if (!str(l.description) || !str(l.unit, 100) || !numOrNull(l.quantity) || !numOrNull(l.unitPrice)) return { ok: false };
    if (l.vat !== null && !str(l.vat, 10)) return { ok: false };
  }
  if (!str(raw.issueDate, 20) || !str(raw.dueDate, 20) || !str(raw.paymentMethod, 20) || !str(raw.currency, 10)) {
    return { ok: false };
  }
  return { ok: true, value: raw as unknown as InvoiceFormValues };
}
