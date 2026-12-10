// lib/invoices/e-invoice/ubl.ts
// Builds a structured, machine-readable e-invoice: OASIS UBL 2.1 Invoice /
// CreditNote conforming to the European e-invoicing standard EN 16931-1
// (CustomizationID urn:cen.eu:en16931:2017). This is the "automatizált
// feldolgozásra alkalmas" format the EU defines an e-invoice as (Directive
// 2014/55/EU art. 2(1): issued, transmitted and received in a structured
// electronic format which allows for its automatic and electronic
// processing) — the PDF is a human-readable rendering only.
//
// Relation to lib/nav/invoice-xml.ts: that file builds the NAV Online Számla
// 3.0 *data report* (adatszolgáltatás) sent to the tax authority. It is not an
// invoice the buyer can import, and it is not changed here. This file builds
// the document handed to the buyer, next to the PDF. Both read the same
// Invoice; neither depends on the other beyond shared helpers (tax number,
// country code, unit parsing, HUF conversion).
//
// Every judgement call below (category mapping, which identifiers go where,
// rounding) is listed in the PR for tax sign-off. Pure function: no I/O.
import { lineItemNetTotal } from "@/lib/invoices/calculations";
import { formatExchangeRate, resolveExchangeRate, toHufAmount } from "@/lib/invoices/exchange-rate";
import { hasInvoiceNumber, type Invoice, type InvoiceLineItem } from "@/lib/invoices/types";
import { resolveVatExemptionReason, resolveVatRate } from "@/lib/invoices/vat";
import { toIsoCountryCode } from "@/lib/nav/country-code";
import { parseHungarianTaxNumber } from "@/lib/nav/customer";
import { toNavDate } from "@/lib/nav/invoice-fields";
import { toNavUnitOfMeasure, type NavUnitOfMeasure } from "@/lib/nav/unit-of-measure";
import { escapeXml } from "@/lib/nav/xml-utils";

export const EN16931_CUSTOMIZATION_ID = "urn:cen.eu:en16931:2017";

const NS_INVOICE = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const NS_CREDIT_NOTE = "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";
const NS_CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const NS_CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";

/** Seller data (the user's company profile). */
export type EInvoiceSeller = {
  name: string;
  /** Hungarian adószám, e.g. 12345678-2-42. */
  taxNumber?: string;
  /** Community VAT number, e.g. HU12345678. */
  euVatNumber?: string;
  address?: string;
  city?: string;
  zipCode?: string;
  country?: string;
  bankAccount?: string;
};

export type EInvoiceInput = {
  invoice: Invoice;
  seller: EInvoiceSeller;
  /** Number of the invoice a storno/helyesbítő refers to (BT-25). */
  referencedInvoiceNumber?: string;
};

export type EInvoiceProblem = { field: string; code: "missing" | "notIssued" | "outOfScopeMixed" | "invalid" };

export type EInvoiceResult =
  | { ok: true; xml: string; documentKind: "Invoice" | "CreditNote" }
  | { ok: false; problems: EInvoiceProblem[] };

/** EN 16931 VAT category codes (UNCL 5305 subset). */
type CategoryCode = "S" | "Z" | "E" | "AE" | "K" | "O";

const VATEX_CODE: Partial<Record<CategoryCode, string>> = {
  AE: "VATEX-EU-AE",
  K: "VATEX-EU-IC",
  O: "VATEX-EU-O",
};

/**
 * InvoHub VAT category → EN 16931 category.
 *  normal 5/18/27 → S, normal 0 → Z
 *  AAM, TAM       → E  (exempt; reason text required, no EU VATEX code fits AAM)
 *  FAD, EUFAD37   → AE (reverse charge: domestic 142. §, intra-EU B2B service 37. §)
 *  KBAET, KBAUK, AHK → K (intra-community exempt supply; KBAUK = new means of transport)
 *  ATK            → O  (outside the scope of VAT)
 */
function categoryOf(line: InvoiceLineItem): CategoryCode {
  switch (line.vatCategory) {
    case "normal":
      return resolveVatRate(line.vatCategory, line.vatRate) === 0 ? "Z" : "S";
    case "AAM":
    case "TAM":
      return "E";
    case "FAD":
    case "EUFAD37":
      return "AE";
    case "KBAET":
    case "KBAUK":
    case "AHK":
      return "K";
    case "ATK":
      return "O";
  }
}

/** UN/ECE Recommendation 20 unit code for the free-text line unit. */
const UNECE_BY_NAV: Record<Exclude<NavUnitOfMeasure, "OWN">, string> = {
  PIECE: "H87",
  KILOGRAM: "KGM",
  TON: "TNE",
  KWH: "KWH",
  DAY: "DAY",
  HOUR: "HUR",
  MINUTE: "MIN",
  MONTH: "MON",
  LITER: "LTR",
  KILOMETER: "KMT",
  CUBIC_METER: "MTQ",
  METER: "MTR",
  LINEAR_METER: "LM",
  CARTON: "XCT",
  PACK: "XPK",
};

const UNECE_OWN: Record<string, string> = { "m²": "MTK", m2: "MTK", nm: "MTK", négyzetméter: "MTK" };

export function toUneceUnitCode(unit: string | undefined | null): string {
  const nav = toNavUnitOfMeasure(unit);
  if (nav.unitOfMeasure !== "OWN") return UNECE_BY_NAV[nav.unitOfMeasure];
  // "alkalom" and anything unrecognised: C62 ("one", unit of count).
  return UNECE_OWN[(nav.unitOfMeasureOwn ?? "").toLowerCase()] ?? "C62";
}

function round2(value: number): number {
  const cents = Math.round(Math.abs(value) * 100) / 100;
  return value < 0 ? -cents : cents;
}

function amount(value: number): string {
  const v = round2(value);
  return (Object.is(v, -0) ? 0 : v).toFixed(2);
}

/** Quantity / price: plain decimal, no trailing zeros, no exponent. */
function decimal(value: number, maxDigits = 6): string {
  const fixed = value.toFixed(maxDigits).replace(/0+$/, "").replace(/\.$/, "");
  return fixed === "-0" ? "0" : fixed;
}

function percent(rate: number): string {
  return decimal(rate, 2);
}

function compactVatNumber(value: string | undefined): string | null {
  const compact = value?.replace(/[\s.-]/g, "").toUpperCase() ?? "";
  return /^[A-Z]{2}[0-9A-Z]{2,13}$/.test(compact) ? compact : null;
}

type PreparedLine = {
  index: number;
  line: InvoiceLineItem;
  category: CategoryCode;
  rate: number;
  quantity: number;
  price: number;
  net: number;
};

function prepareLines(lines: InvoiceLineItem[], sign: 1 | -1): PreparedLine[] {
  return lines.map((line, i) => {
    let quantity = line.quantity * sign;
    let price = line.unitPrice;
    // BR-27: the item net price must not be negative — carry the sign on the quantity.
    if (price < 0) {
      price = -price;
      quantity = -quantity;
    }
    const category = categoryOf(line);
    return {
      index: i + 1,
      line,
      category,
      rate: category === "S" ? resolveVatRate(line.vatCategory, line.vatRate) : 0,
      quantity,
      price,
      net: round2(lineItemNetTotal(line) * sign),
    };
  });
}

type Breakdown = {
  category: CategoryCode;
  rate: number;
  taxable: number;
  tax: number;
  reasons: string[];
};

const CATEGORY_ORDER: CategoryCode[] = ["S", "Z", "E", "AE", "K", "O"];

function vatBreakdown(lines: PreparedLine[]): Breakdown[] {
  const groups = new Map<string, Breakdown>();
  for (const p of lines) {
    const key = `${p.category}:${p.rate}`;
    const group = groups.get(key) ?? { category: p.category, rate: p.rate, taxable: 0, tax: 0, reasons: [] };
    group.taxable = round2(group.taxable + p.net);
    if (p.category !== "S" && p.category !== "Z") {
      const reason = resolveVatExemptionReason(p.line.vatCategory, p.line.vatExemptionReason);
      if (reason && !group.reasons.includes(reason)) group.reasons.push(reason);
    }
    groups.set(key, group);
  }
  // BR-CO-17: category tax = taxable × rate / 100, rounded to 2 decimals.
  for (const group of groups.values()) group.tax = round2((group.taxable * group.rate) / 100);
  return Array.from(groups.values()).sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || b.rate - a.rate
  );
}

function el(tag: string, value: string | undefined | null, attrs = ""): string {
  if (value === undefined || value === null || value === "") return "";
  return `<${tag}${attrs}>${escapeXml(value)}</${tag}>`;
}

function money(tag: string, value: number, currency: string): string {
  return `<${tag} currencyID="${escapeXml(currency)}">${amount(value)}</${tag}>`;
}

type Address = { street?: string; city?: string; zip?: string; country: string };

function addressXml(a: Address): string {
  return (
    `<cac:PostalAddress>` +
    el("cbc:StreetName", a.street?.trim()) +
    el("cbc:CityName", a.city?.trim()) +
    el("cbc:PostalZone", a.zip?.trim()) +
    `<cac:Country><cbc:IdentificationCode>${a.country}</cbc:IdentificationCode></cac:Country>` +
    `</cac:PostalAddress>`
  );
}

function taxSchemeXml(companyId: string, scheme: "VAT" | "FC"): string {
  return (
    `<cac:PartyTaxScheme>${el("cbc:CompanyID", companyId)}` +
    `<cac:TaxScheme><cbc:ID>${scheme}</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`
  );
}

function taxCategoryXml(tag: "cac:TaxCategory" | "cac:ClassifiedTaxCategory", b: { category: CategoryCode; rate: number; reasons?: string[] }): string {
  const reasons = b.reasons ?? [];
  const code = tag === "cac:TaxCategory" ? VATEX_CODE[b.category] : undefined;
  return (
    `<${tag}><cbc:ID>${b.category}</cbc:ID>` +
    // BR-O-5 / BR-O-10: "not subject to VAT" carries no rate at all.
    (b.category === "O" ? "" : `<cbc:Percent>${percent(b.rate)}</cbc:Percent>`) +
    el("cbc:TaxExemptionReasonCode", code) +
    (tag === "cac:TaxCategory" && reasons.length ? el("cbc:TaxExemptionReason", reasons.join("; ")) : "") +
    `<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></${tag}>`
  );
}

const PAYMENT_MEANS_CODE = { transfer: "30", cash: "10", card: "48", other: "1" } as const;

function typeCodeOf(invoice: Invoice): string {
  switch (invoice.documentType) {
    case "storno":
      return "381";
    case "modify":
      return "384";
    case "advance":
      return "386";
    default:
      return "380";
  }
}

export function buildUblEInvoice(input: EInvoiceInput): EInvoiceResult {
  const { invoice, seller } = input;
  const problems: EInvoiceProblem[] = [];

  if (invoice.status === "draft" || invoice.documentType === "proforma" || !hasInvoiceNumber(invoice)) {
    return { ok: false, problems: [{ field: "status", code: "notIssued" }] };
  }

  const isCorrection = invoice.documentType === "storno" || invoice.documentType === "modify";
  const referenced = input.referencedInvoiceNumber?.trim();
  if (isCorrection && !referenced) problems.push({ field: "referencedInvoiceNumber", code: "missing" });

  const rate = resolveExchangeRate(invoice);
  if (!rate.ok) problems.push({ field: "exchangeRate", code: "missing" });

  // Seller — Hungarian adószám is mandatory on a Hungarian invoice (Áfa tv. 169. § c).
  const sellerTax = parseHungarianTaxNumber(seller.taxNumber);
  if (!seller.name?.trim()) problems.push({ field: "seller.name", code: "missing" });
  if (!seller.taxNumber?.trim()) problems.push({ field: "seller.taxNumber", code: "missing" });
  else if (!sellerTax) problems.push({ field: "seller.taxNumber", code: "invalid" });
  // InvoHub is for Hungarian EVs: an unset seller country means HU.
  const sellerCountry = seller.country?.trim() ? toIsoCountryCode(seller.country) : "HU";
  if (!seller.city?.trim() || !seller.zipCode?.trim() || !seller.address?.trim() || !sellerCountry) {
    problems.push({ field: "seller.address", code: "missing" });
  }

  // Buyer — address snapshot frozen at issue (Áfa tv. 169. § e); unset country = domestic.
  const buyerCountry = invoice.clientCountry?.trim() ? toIsoCountryCode(invoice.clientCountry) : "HU";
  if (
    !invoice.clientName?.trim() ||
    !invoice.clientCity?.trim() ||
    !invoice.clientZipCode?.trim() ||
    !invoice.clientAddress?.trim() ||
    !buyerCountry
  ) {
    problems.push({ field: "buyer.address", code: "missing" });
  }

  const isCreditNote = invoice.documentType === "storno";
  const lines = prepareLines(invoice.lineItems, isCreditNote ? -1 : 1);
  if (lines.length === 0) problems.push({ field: "lineItems", code: "missing" });
  const categories = new Set(lines.map((l) => l.category));
  // BR-O-11..14: an invoice with an "O" line may contain no other category.
  if (categories.has("O") && categories.size > 1) problems.push({ field: "lineItems", code: "outOfScopeMixed" });

  if (problems.length > 0 || !rate.ok) return { ok: false, problems };

  const currency = invoice.currency;
  const issueDate = toNavDate(invoice.issueDate) ?? invoice.issueDate.slice(0, 10);
  const dueDate = toNavDate(invoice.dueDate) ?? undefined;
  const deliveryDate = toNavDate(invoice.fulfillmentDate) ?? issueDate;

  // ── VAT identifiers ─────────────────────────────────────────────────
  // BT-31 (seller VAT id): S/Z/AE/K need one (BR-S-2, BR-Z-2, BR-AE-2,
  // BR-IC-2); O forbids it (BR-O-2). E is satisfied by BT-32 alone, so an
  // alanyi adómentes EV is not given a VAT id it may not have.
  const needsVatId = ["S", "Z", "AE", "K"].some((c) => categories.has(c as CategoryCode));
  const forbidsVatId = categories.has("O");
  const sellerVatId = forbidsVatId
    ? null
    : compactVatNumber(seller.euVatNumber) ?? (needsVatId && sellerTax ? `HU${sellerTax.taxpayerId}` : null);

  const buyerHuTax = parseHungarianTaxNumber(invoice.clientTaxNumber);
  const buyerVatId = forbidsVatId
    ? null
    : compactVatNumber(invoice.clientEuVatNumber) ?? (buyerHuTax ? `HU${buyerHuTax.taxpayerId}` : null);
  const buyerTaxNumber = invoice.clientTaxNumber?.trim();

  const breakdown = vatBreakdown(lines);
  const lineTotal = round2(lines.reduce((sum, l) => sum + l.net, 0));
  const taxTotal = round2(breakdown.reduce((sum, b) => sum + b.tax, 0));
  const inclusive = round2(lineTotal + taxTotal);

  // ── Header ──────────────────────────────────────────────────────────
  const notes: string[] = [];
  if (invoice.notes?.trim()) notes.push(invoice.notes.trim());
  if (currency !== "HUF") notes.push(`Árfolyam: 1 ${currency} = ${formatExchangeRate(rate.rate)} HUF`);

  const root = isCreditNote ? "CreditNote" : "Invoice";
  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(`<${root} xmlns="${isCreditNote ? NS_CREDIT_NOTE : NS_INVOICE}" xmlns:cac="${NS_CAC}" xmlns:cbc="${NS_CBC}">`);
  parts.push(`<cbc:CustomizationID>${EN16931_CUSTOMIZATION_ID}</cbc:CustomizationID>`);
  parts.push(el("cbc:ID", invoice.invoiceNumber));
  parts.push(`<cbc:IssueDate>${issueDate}</cbc:IssueDate>`);
  if (!isCreditNote) parts.push(el("cbc:DueDate", dueDate));
  parts.push(`<cbc:${root}TypeCode>${typeCodeOf(invoice)}</cbc:${root}TypeCode>`);
  for (const note of notes) parts.push(el("cbc:Note", note));
  parts.push(el("cbc:DocumentCurrencyCode", currency));
  // BT-6: Hungarian VAT must also be stated in HUF on a foreign-currency invoice (Áfa tv. 80. §).
  if (currency !== "HUF") parts.push(`<cbc:TaxCurrencyCode>HUF</cbc:TaxCurrencyCode>`);
  if (referenced) {
    parts.push(`<cac:BillingReference><cac:InvoiceDocumentReference>${el("cbc:ID", referenced)}</cac:InvoiceDocumentReference></cac:BillingReference>`);
  }

  // ── Parties ─────────────────────────────────────────────────────────
  parts.push(
    `<cac:AccountingSupplierParty><cac:Party>` +
      addressXml({ street: seller.address, city: seller.city, zip: seller.zipCode, country: sellerCountry! }) +
      (sellerVatId ? taxSchemeXml(sellerVatId, "VAT") : "") +
      // BT-32: the full Hungarian adószám as the seller's tax registration id.
      taxSchemeXml(seller.taxNumber!.trim(), "FC") +
      // BT-30: the adószám again as legal registration id — BR-CO-26 needs
      // BT-29/30/31, and an alanyi adómentes or ATK invoice has no BT-31.
      `<cac:PartyLegalEntity>${el("cbc:RegistrationName", seller.name.trim())}${el("cbc:CompanyID", seller.taxNumber!.trim())}</cac:PartyLegalEntity>` +
      `</cac:Party></cac:AccountingSupplierParty>`
  );
  parts.push(
    `<cac:AccountingCustomerParty><cac:Party>` +
      addressXml({ street: invoice.clientAddress, city: invoice.clientCity, zip: invoice.clientZipCode, country: buyerCountry! }) +
      (buyerVatId ? taxSchemeXml(buyerVatId, "VAT") : "") +
      `<cac:PartyLegalEntity>${el("cbc:RegistrationName", invoice.clientName.trim())}` +
      // BT-47: a domestic buyer's full adószám (Áfa tv. 169. § d).
      (buyerTaxNumber && buyerHuTax ? el("cbc:CompanyID", buyerTaxNumber) : "") +
      `</cac:PartyLegalEntity>` +
      `</cac:Party></cac:AccountingCustomerParty>`
  );

  // ── Delivery (BT-72; BT-80 deliver-to country for intra-EU, BR-IC-12) ─
  parts.push(
    `<cac:Delivery><cbc:ActualDeliveryDate>${deliveryDate}</cbc:ActualDeliveryDate>` +
      (categories.has("K")
        ? `<cac:DeliveryLocation><cac:Address><cac:Country><cbc:IdentificationCode>${buyerCountry}</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>`
        : "") +
      `</cac:Delivery>`
  );

  // ── Payment ─────────────────────────────────────────────────────────
  const bankAccount = seller.bankAccount?.trim();
  const method = invoice.paymentMethod ?? "transfer";
  // BR-61: credit transfer requires the payee account; without one, "1" (not defined).
  const meansCode = method === "transfer" && !bankAccount ? "1" : PAYMENT_MEANS_CODE[method];
  parts.push(
    `<cac:PaymentMeans><cbc:PaymentMeansCode>${meansCode}</cbc:PaymentMeansCode>` +
      (isCreditNote ? el("cbc:PaymentDueDate", dueDate) : "") +
      el("cbc:PaymentID", invoice.invoiceNumber) +
      (meansCode === "30" && bankAccount ? `<cac:PayeeFinancialAccount>${el("cbc:ID", bankAccount)}</cac:PayeeFinancialAccount>` : "") +
      `</cac:PaymentMeans>`
  );

  // ── Totals ──────────────────────────────────────────────────────────
  parts.push(
    `<cac:TaxTotal>${money("cbc:TaxAmount", taxTotal, currency)}` +
      breakdown
        .map(
          (b) =>
            `<cac:TaxSubtotal>${money("cbc:TaxableAmount", b.taxable, currency)}${money("cbc:TaxAmount", b.tax, currency)}` +
            taxCategoryXml("cac:TaxCategory", b) +
            `</cac:TaxSubtotal>`
        )
        .join("") +
      `</cac:TaxTotal>`
  );
  if (currency !== "HUF") {
    // BT-111: per-line HUF conversion then sum, exactly like the NAV report.
    const taxHuf = round2(lines.reduce((sum, p) => sum + toHufAmount((p.net * p.rate) / 100, rate.rate), 0));
    parts.push(`<cac:TaxTotal>${money("cbc:TaxAmount", taxHuf, "HUF")}</cac:TaxTotal>`);
  }
  parts.push(
    `<cac:LegalMonetaryTotal>` +
      money("cbc:LineExtensionAmount", lineTotal, currency) +
      money("cbc:TaxExclusiveAmount", lineTotal, currency) +
      money("cbc:TaxInclusiveAmount", inclusive, currency) +
      money("cbc:PayableAmount", inclusive, currency) +
      `</cac:LegalMonetaryTotal>`
  );

  // ── Lines ───────────────────────────────────────────────────────────
  const lineTag = isCreditNote ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = isCreditNote ? "CreditedQuantity" : "InvoicedQuantity";
  for (const p of lines) {
    const description = p.line.description.trim() || "-";
    parts.push(
      `<cac:${lineTag}><cbc:ID>${p.index}</cbc:ID>` +
        el("cbc:Note", p.line.comment?.trim()) +
        `<cbc:${qtyTag} unitCode="${toUneceUnitCode(p.line.unit)}">${decimal(p.quantity)}</cbc:${qtyTag}>` +
        money("cbc:LineExtensionAmount", p.net, currency) +
        `<cac:Item>${el("cbc:Name", description)}` +
        taxCategoryXml("cac:ClassifiedTaxCategory", { category: p.category, rate: p.rate }) +
        `</cac:Item>` +
        `<cac:Price><cbc:PriceAmount currencyID="${escapeXml(currency)}">${decimal(p.price)}</cbc:PriceAmount></cac:Price>` +
        `</cac:${lineTag}>`
    );
  }
  parts.push(`</${root}>`);

  return { ok: true, xml: parts.filter(Boolean).join("\n"), documentKind: root };
}

export function eInvoiceFilename(invoiceNumber: string): string {
  const safe = invoiceNumber.trim().replace(/[^A-Za-z0-9_.-]+/g, "-") || "szamla";
  return `${safe}.ubl.xml`;
}
