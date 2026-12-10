// lib/nav/invoice-digest.ts
// NAV Online Számla 3.0 queryInvoiceDigest (INBOUND): invoices other
// taxpayers issued TO this taxpayer. Pure helpers: response parsing, the
// issue-date windows a range is split into, and the incoming_invoice row a
// digest becomes. Element names follow invoiceApi.xsd InvoiceDigestType.
import { extractAllBlocks, extractBlock, extractTag } from "@/lib/nav/xml-utils";

/**
 * Widest issue-date range one query may cover. NAV refuses wider
 * invoiceIssueDate intervals (OSA 3.0 interface spec, queryInvoiceDigest:
 * at most 35 days), so longer ranges are split into several queries.
 */
export const MAX_DIGEST_WINDOW_DAYS = 35;

export type InvoiceDigest = {
  invoiceNumber: string;
  invoiceOperation: string;
  invoiceCategory: string | null;
  invoiceIssueDate: string;
  supplierTaxNumber: string;
  supplierName: string;
  customerTaxNumber: string | null;
  paymentMethod: string | null;
  paymentDate: string | null;
  invoiceDeliveryDate: string | null;
  currency: string;
  invoiceNetAmount: number;
  invoiceNetAmountHUF: number | null;
  invoiceVatAmount: number;
  invoiceVatAmountHUF: number | null;
  originalInvoiceNumber: string | null;
  modificationIndex: number | null;
};

export type InvoiceDigestPage = { currentPage: number; availablePage: number; digests: InvoiceDigest[] };

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const text = (xml: string, tag: string): string | null => {
  const v = extractTag(xml, tag);
  return v === null || v === "" ? null : unescapeXml(v);
};
const num = (xml: string, tag: string): number | null => {
  const v = text(xml, tag);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function parseInvoiceDigestResponse(xml: string): InvoiceDigestPage {
  const result = extractBlock(xml, "invoiceDigestResult") ?? "";
  const digests = extractAllBlocks(result, "invoiceDigest").map<InvoiceDigest>((d) => ({
    invoiceNumber: text(d, "invoiceNumber") ?? "",
    invoiceOperation: text(d, "invoiceOperation") ?? "CREATE",
    invoiceCategory: text(d, "invoiceCategory"),
    invoiceIssueDate: text(d, "invoiceIssueDate") ?? "",
    supplierTaxNumber: text(d, "supplierTaxNumber") ?? "",
    supplierName: text(d, "supplierName") ?? "",
    customerTaxNumber: text(d, "customerTaxNumber"),
    paymentMethod: text(d, "paymentMethod"),
    paymentDate: text(d, "paymentDate"),
    invoiceDeliveryDate: text(d, "invoiceDeliveryDate"),
    currency: text(d, "currency") ?? "HUF",
    invoiceNetAmount: num(d, "invoiceNetAmount") ?? 0,
    invoiceNetAmountHUF: num(d, "invoiceNetAmountHUF"),
    invoiceVatAmount: num(d, "invoiceVatAmount") ?? 0,
    invoiceVatAmountHUF: num(d, "invoiceVatAmountHUF"),
    originalInvoiceNumber: text(d, "originalInvoiceNumber"),
    modificationIndex: num(d, "modificationIndex"),
  }));
  return {
    currentPage: num(result, "currentPage") ?? 1,
    availablePage: num(result, "availablePage") ?? 0,
    digests: digests.filter((d) => d.invoiceNumber && d.supplierTaxNumber),
  };
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Contiguous issue-date windows covering [from, to] (inclusive), newest first, each at most MAX_DIGEST_WINDOW_DAYS long. */
export function digestWindows(from: string, to: string): { dateFrom: string; dateTo: string }[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  let end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  const out: { dateFrom: string; dateTo: string }[] = [];
  while (end >= start) {
    const windowStart = Math.max(start, end - (MAX_DIGEST_WINDOW_DAYS - 1) * DAY_MS);
    out.push({ dateFrom: isoDay(windowStart), dateTo: isoDay(end) });
    end = windowStart - DAY_MS;
  }
  return out;
}

export type IncomingRowFields = {
  navInvoiceId: string;
  supplierName: string;
  supplierTaxNumber: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  totalAmount: string;
  currency: string;
};

/**
 * The incoming_invoice fields for one digest. An invoice number is unique
 * per supplier only, so the key is "<supplier tax number>/<invoice number>".
 * Gross = net + VAT in the invoice currency; the due date is NAV paymentDate.
 */
export function digestToIncomingRow(d: InvoiceDigest): IncomingRowFields {
  return {
    navInvoiceId: `${d.supplierTaxNumber}/${d.invoiceNumber}`,
    supplierName: d.supplierName,
    supplierTaxNumber: d.supplierTaxNumber,
    invoiceNumber: d.invoiceNumber,
    issueDate: d.invoiceIssueDate,
    dueDate: d.paymentDate,
    totalAmount: (Math.round((d.invoiceNetAmount + d.invoiceVatAmount) * 100) / 100).toFixed(2),
    currency: d.currency,
  };
}
