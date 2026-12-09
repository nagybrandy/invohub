// lib/webshop/order-to-invoice.ts
// Pure mapper: webshop order (schemaVersion 1) -> ExternalInvoiceInput draft
// plus review reasons. No DB, no network, no clock, no id generation. The
// route does the I/O (NAV lookup) and feeds the result to the existing
// createInvoiceFromPayload — there is no second invoice-creation path.
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { ExternalInvoiceInput, ExternalLineItemInput } from "@/lib/invoices/create-from-payload";
import type { InvoiceCurrency, InvoiceLineItem, PaymentMethod, VatRate } from "@/lib/invoices/types";
import { parseHuTaxNumber } from "@/lib/webshop/hu-tax-number";
import type { ReviewReason, TaxpayerCheck, WebshopLine, WebshopOrderV1 } from "@/lib/webshop/types";

export type MapContext = {
  seller: { vatExempt: boolean };
  /** Seller-side NAV lookup result; null = not attempted / unavailable. */
  taxpayer: TaxpayerCheck | null;
  /** YYYY-MM-DD in Europe/Budapest, injected. */
  today: string;
  connection: { paymentTermDays: number };
};

export type MapResult = {
  invoice: ExternalInvoiceInput;
  reasons: ReviewReason[];
  /** Budapest calendar date to pass to markInvoicePaid, or null when unpaid. */
  markPaidAt: string | null;
  grossTotal: number;
  isB2B: boolean;
};

const TAXED_RATES: VatRate[] = [5, 18, 27];
const RATE_TOLERANCE_PP = 0.5;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function budapestDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function resolveRate(line: WebshopLine): VatRate | null {
  const declared = line.taxRatePercent ?? null;
  const declaredOk = declared !== null && (TAXED_RATES as number[]).includes(declared);
  if (declared !== null && !declaredOk) return null;
  if (line.netTotal === 0) return declaredOk ? (declared as VatRate) : null;
  const implied = (line.taxTotal / line.netTotal) * 100;
  if (declaredOk) {
    return Math.abs(implied - (declared as number)) <= RATE_TOLERANCE_PP ? (declared as VatRate) : null;
  }
  const matches = TAXED_RATES.filter((r) => Math.abs(implied - r) <= RATE_TOLERANCE_PP);
  return matches.length === 1 ? matches[0] : null;
}

function personName(order: WebshopOrderV1, hu: boolean): string {
  const { firstName = "", lastName = "" } = order.buyer;
  return (hu ? `${lastName} ${firstName}` : `${firstName} ${lastName}`).trim();
}

export function orderToInvoice(order: WebshopOrderV1, ctx: MapContext): MapResult {
  const reasons: ReviewReason[] = [];
  const { buyer } = order;
  const billing = buyer.billing ?? {};
  const country = (billing.country ?? "").trim().toUpperCase();
  const hu = country === "HU";

  // --- Buyer -------------------------------------------------------------
  const typedTax = buyer.taxNumber?.trim() || null;
  const euVat = buyer.euVatNumber?.trim() || null;
  const isB2B = buyer.isCompany || typedTax !== null || euVat !== null;

  let clientName = isB2B ? buyer.companyName?.trim() || personName(order, hu) : personName(order, hu) || buyer.companyName?.trim() || "";
  let clientTaxNumber: string | undefined;
  let zip = billing.zip?.trim() ?? "";
  let city = billing.city?.trim() ?? "";
  let street = [billing.line1?.trim(), billing.line2?.trim()].filter(Boolean).join(" ");

  // A HU adószám is checked whenever one was typed, even next to an EU VAT
  // number: a domestic invoice to a Hungarian business shows the buyer's
  // adószám (Áfa tv. 169. § d) pont). A Hungarian buyer with only a
  // HU-prefixed EU VAT number goes to review instead of auto-finalizing.
  if (isB2B && !typedTax && euVat && (hu || euVat.toUpperCase().startsWith("HU"))) {
    reasons.push({ code: "domesticTaxNumberMissing", blocking: false });
  }
  if (isB2B && (typedTax || !euVat)) {
    const parsed = typedTax ? parseHuTaxNumber(typedTax) : ({ ok: false } as const);
    if (!typedTax || !parsed.ok) {
      reasons.push({ code: "invalidTaxNumber", blocking: false });
      clientTaxNumber = typedTax ?? undefined;
    } else {
      clientTaxNumber = parsed.normalized;
      if (ctx.taxpayer === null) {
        reasons.push({ code: "taxNumberUnverified", blocking: false });
      } else if (ctx.taxpayer.status === "invalid") {
        reasons.push({ code: "invalidTaxNumber", blocking: false });
      } else if (ctx.taxpayer.incorporation === "ORGANIZATION") {
        // Owner decision "Companies only", fail closed: NAV name/address are
        // auto-filled ONLY for incorporation === "ORGANIZATION". SELF_EMPLOYED
        // (EV), TAXABLE_PERSON, missing or unknown values (incl. demo mode) are
        // validated only and keep the shop's data.
        const t = ctx.taxpayer;
        clientName = t.name?.trim() || clientName;
        zip = t.zipCode?.trim() || zip;
        city = t.city?.trim() || city;
        street = t.address?.trim() || street;
      }
    }
  }

  // --- Lines -------------------------------------------------------------
  const entries = order.lines.map((line, index) => ({ line, index }));
  const ordered = [
    ...entries.filter((e) => e.line.type === "product"),
    ...entries.filter((e) => e.line.type === "shipping"),
    ...entries.filter((e) => e.line.type === "fee"),
  ];

  const lineItems: ExternalLineItemInput[] = [];
  let mismatchReported = false;
  for (const { line, index } of ordered) {
    if (line.type === "shipping" && line.netTotal === 0 && line.taxTotal === 0) continue;

    let description = line.type === "shipping" ? `Szállítási díj – ${line.name}` : line.name;
    const unit = line.unit?.trim() || "db";
    let quantity = line.type === "product" ? line.quantity : 1;
    let unitPrice = round2(line.netTotal / quantity);
    if (round2(unitPrice * quantity) !== round2(line.netTotal)) {
      description = `${description} (${quantity} ${unit})`;
      quantity = 1;
      unitPrice = line.netTotal;
    }

    let vatCategory: ExternalLineItemInput["vatCategory"] = "normal";
    let vatRate: VatRate = 27;
    if (ctx.seller.vatExempt) {
      vatCategory = "AAM";
      vatRate = 0;
      if (line.taxTotal !== 0 && !mismatchReported) {
        mismatchReported = true;
        reasons.push({ code: "vatMismatch", blocking: true, lineIndex: index });
      }
    } else {
      const rate = resolveRate(line);
      if (rate === null) {
        reasons.push({ code: "unknownVat", blocking: true, lineIndex: index });
      } else {
        vatRate = rate;
      }
    }

    lineItems.push({ description, quantity, unit, unitPrice, vatRate, vatCategory });
  }

  // --- Totals ------------------------------------------------------------
  const calcLines: InvoiceLineItem[] = lineItems.map((l, i) => ({
    id: `webshop-${i}`,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    vatRate: l.vatRate ?? 27,
    vatCategory: l.vatCategory ?? "normal",
    unit: l.unit,
  }));
  const grossTotal = calculateInvoiceTotals(calcLines).totalAmount;
  const tolerance = order.order.currency === "HUF" ? 2 : 0.02;
  if (Math.abs(grossTotal - order.order.total) > tolerance) {
    reasons.push({
      code: "totalMismatch",
      blocking: true,
      detail: { orderTotal: order.order.total, invoiceTotal: round2(grossTotal) },
    });
  }

  // --- Dates -------------------------------------------------------------
  const paidDate = order.order.paidAt ? budapestDate(order.order.paidAt) : null;
  const fulfilledDate = order.order.fulfilledAt ? budapestDate(order.order.fulfilledAt) : null;
  // TODO(needs-human-review, tax): confirm with the tax professional that a
  // paid-but-not-shipped order may use the payment date as teljesítés on a
  // normal invoice (vs. an előlegszámla) - see spec 6.9.
  const fulfillmentDate = fulfilledDate ?? paidDate;
  if (!fulfillmentDate || fulfillmentDate > ctx.today) {
    reasons.push({ code: "missingFulfillmentDate", blocking: true });
  }

  // --- Payment & notes ---------------------------------------------------
  const method = order.payment?.method;
  let paymentMethod: PaymentMethod = "other";
  const notes: string[] = [];
  let host = "";
  try {
    host = order.shop?.url ? new URL(order.shop.url).host : "";
  } catch {
    host = "";
  }
  notes.push(`Webshop-rendelés: #${order.order.number ?? order.order.id}${host ? ` (${host})` : ""}`);
  const coupons = (order.discounts ?? []).map((d) => d.code).filter(Boolean);
  if (coupons.length) notes.push(`Kupon: ${coupons.join(", ")}`);
  if (method === "card" || method === "transfer" || method === "cash") {
    paymentMethod = method;
  } else if (method === "cod") {
    notes.push("Fizetési mód: utánvét");
  } else if (order.payment?.methodTitle) {
    notes.push(`Fizetési mód: ${order.payment.methodTitle}`);
  }

  const invoice: ExternalInvoiceInput = {
    documentType: "invoice",
    status: "draft",
    clientName,
    clientTaxNumber,
    clientZipCode: zip,
    clientCity: city,
    clientAddress: street,
    clientCountry: country || undefined,
    clientEuVatNumber: euVat ?? undefined,
    issueDate: ctx.today,
    dueDate: paidDate ? ctx.today : addDays(ctx.today, ctx.connection.paymentTermDays),
    fulfillmentDate: fulfillmentDate ?? undefined,
    currency: order.order.currency as InvoiceCurrency,
    lineItems,
    notes: notes.join("\n"),
    paymentMethod,
  };

  return { invoice, reasons, markPaidAt: paidDate, grossTotal, isB2B };
}
