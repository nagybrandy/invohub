// lib/nav/readback.ts
// Pure helpers for the NAV "read-back" check: after NAV reports a submission
// DONE, queryInvoiceData returns what NAV actually stored; we summarise the
// key fields of both sides (the XML we send vs. the XML NAV returns) and diff
// them. No network, no DB.
import { childOf, childrenOf, parseXmlTree, pathOf, XmlParseError, type XmlNode } from "@/lib/nav/xml-tree";

export type NavInvoiceSummary = {
  invoiceNumber: string | null;
  issueDate: string | null;
  supplierTaxNumber: string | null;
  customerTaxNumber: string | null;
  currency: string | null;
  netAmount: string | null;
  vatAmount: string | null;
  grossAmount: string | null;
  lineCount: number;
};

export type NavReadbackField = keyof NavInvoiceSummary;

export type NavReadbackDiffEntry = {
  field: NavReadbackField;
  expected: string;
  actual: string;
};

export type NavReadbackComparison = { matches: boolean; diffs: NavReadbackDiffEntry[] };

const AMOUNT_FIELDS: NavReadbackField[] = ["netAmount", "vatAmount", "grossAmount"];
const FIELDS: NavReadbackField[] = [
  "invoiceNumber",
  "issueDate",
  "supplierTaxNumber",
  "customerTaxNumber",
  "currency",
  "netAmount",
  "vatAmount",
  "grossAmount",
  "lineCount",
];

function text(node: XmlNode | undefined): string | null {
  return node && node.text !== "" ? node.text : null;
}

/** Summarises InvoiceData XML; null when it is not parseable InvoiceData. */
export function summarizeNavInvoiceXml(xml: string): NavInvoiceSummary | null {
  let root: XmlNode;
  try {
    root = parseXmlTree(xml);
  } catch (error) {
    if (error instanceof XmlParseError) return null;
    throw error;
  }
  if (root.name !== "InvoiceData") return null;

  const invoice = pathOf(root, "invoiceMain", "invoice");
  const head = childOf(invoice, "invoiceHead");
  const detail = childOf(head, "invoiceDetail");
  const summary = childOf(invoice, "invoiceSummary");
  const normal = childOf(summary, "summaryNormal") ?? childOf(summary, "summarySimplified");

  return {
    invoiceNumber: text(childOf(root, "invoiceNumber")),
    issueDate: text(childOf(root, "invoiceIssueDate")),
    supplierTaxNumber: text(pathOf(head, "supplierInfo", "supplierTaxNumber", "taxpayerId")),
    customerTaxNumber: text(pathOf(head, "customerInfo", "customerVatData", "customerTaxNumber", "taxpayerId")),
    currency: text(childOf(detail, "currencyCode")),
    netAmount: text(childOf(normal, "invoiceNetAmount")),
    vatAmount: text(childOf(normal, "invoiceVatAmount")),
    grossAmount: text(pathOf(summary, "summaryGrossData", "invoiceGrossAmount")),
    lineCount: childrenOf(childOf(invoice, "invoiceLines"), "line").length,
  };
}

function normalize(field: NavReadbackField, value: string | number | null): string {
  if (value === null) return "";
  if (AMOUNT_FIELDS.includes(field)) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(2) : String(value);
  }
  return String(value);
}

/** Field-by-field diff; `expected` is what we sent, `actual` is what NAV stored. */
export function compareNavReadback(expected: NavInvoiceSummary, actual: NavInvoiceSummary): NavReadbackComparison {
  const diffs: NavReadbackDiffEntry[] = [];
  for (const field of FIELDS) {
    const e = normalize(field, expected[field]);
    const a = normalize(field, actual[field]);
    if (e !== a) diffs.push({ field, expected: e, actual: a });
  }
  return { matches: diffs.length === 0, diffs };
}

/** Compact one-line description, e.g. "grossAmount: 254.00 → 999.00; currency: HUF → EUR". */
export function formatNavReadbackDiff(comparison: NavReadbackComparison): string {
  return comparison.diffs.map((d) => `${d.field}: ${d.expected || "-"} → ${d.actual || "-"}`).join("; ");
}
