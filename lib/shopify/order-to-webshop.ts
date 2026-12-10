// lib/shopify/order-to-webshop.ts
// Pure adapter: Shopify order (orders/paid webhook payload) -> the shared
// webshop order payload (schemaVersion 1). Everything after this - validation,
// NAV adószám lookup, invoice mapping, the draft/auto-finalize decision - is
// the same path the WooCommerce plugin uses (lib/webshop/*). This module
// decides nothing about VAT: an unclear line stays unclear (taxRatePercent
// null, mapper flags it), so no uncertain invoice is ever auto-finalized.
//
// Amounts: shop-currency fields (`price`, `total_price`, tax line `price`).
// With taxes_included the line price is gross; net = gross - tax.
import type {
  ShopifyAddress,
  ShopifyDiscountAllocation,
  ShopifyMoney,
  ShopifyOrder,
  ShopifyTaxLine,
} from "@/lib/shopify/order-types";
import type { WebshopAddress, WebshopLine, WebshopOrderV1 } from "@/lib/webshop/types";

/** Cart/checkout attribute names a merchant may use for the buyer's adószám (lower-cased, accents kept). */
const TAX_NUMBER_ATTRIBUTES = ["adószám", "adoszam", "tax number", "tax_number", "taxnumber", "vat number", "vat_number"];
const EU_VAT_ATTRIBUTES = ["közösségi adószám", "kozossegi adoszam", "eu vat number", "eu_vat_number"];

const round2 = (n: number) => Math.round(n * 100) / 100;

function money(v: ShopifyMoney | null | undefined): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : NaN;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const discountSum = (d: ShopifyDiscountAllocation[] | null | undefined) => sum((d ?? []).map((x) => money(x.amount) || 0));
const taxSum = (t: ShopifyTaxLine[] | null | undefined) => sum((t ?? []).map((x) => money(x.price) || 0));

/** One tax line with a rate -> that rate in percent; none or several -> null (mapper infers or flags). */
function singleRate(t: ShopifyTaxLine[] | null | undefined): number | null {
  const lines = (t ?? []).filter((x) => (money(x.price) || 0) !== 0 || typeof x.rate === "number");
  if (lines.length !== 1 || typeof lines[0].rate !== "number") return null;
  return round2(lines[0].rate * 100);
}

function clean(v: string | null | undefined): string | undefined {
  const t = typeof v === "string" ? v.trim() : "";
  return t || undefined;
}

function address(a: ShopifyAddress | null | undefined): WebshopAddress | null {
  if (!a) return null;
  return {
    country: clean(a.country_code)?.toUpperCase(),
    zip: clean(a.zip),
    city: clean(a.city),
    line1: clean(a.address1),
    line2: clean(a.address2),
  };
}

function attribute(order: ShopifyOrder, names: string[]): string | null {
  for (const attr of order.note_attributes ?? []) {
    const name = attr?.name?.trim().toLowerCase();
    if (name && names.includes(name)) return clean(attr.value) ?? null;
  }
  return null;
}

function payment(gateways: string[] | null | undefined): WebshopOrderV1["payment"] {
  const first = (gateways ?? []).map((g) => g?.trim()).find(Boolean);
  if (!first) return undefined;
  const g = first.toLowerCase();
  if (g === "shopify_payments" || g === "shopify payments") return { method: "card", methodTitle: first };
  if (g.includes("bank deposit") || g.includes("bank_deposit") || g.includes("átutalás")) return { method: "transfer", methodTitle: first };
  if (g.includes("cash on delivery") || g.includes("(cod)") || g === "cod" || g.includes("utánvét")) return { method: "cod", methodTitle: first };
  return { method: "other", methodTitle: first };
}

function line(
  type: WebshopLine["type"],
  name: string,
  quantity: number,
  unitPrice: number,
  discounts: number,
  tax: number,
  rate: number | null,
  taxesIncluded: boolean,
  sku?: string
): WebshopLine {
  const afterDiscount = unitPrice * quantity - discounts;
  const net = taxesIncluded ? afterDiscount - tax : afterDiscount;
  return {
    type,
    name,
    ...(sku ? { sku } : {}),
    quantity,
    netTotal: round2(net),
    taxTotal: round2(tax),
    taxRatePercent: rate,
  };
}

export function shopifyOrderToWebshopOrder(order: ShopifyOrder, opts: { shopDomain: string }): unknown {
  const taxesIncluded = order.taxes_included === true;
  const billing = order.billing_address ?? order.shipping_address ?? null;
  const company = clean(billing?.company);
  const taxNumber = attribute(order, TAX_NUMBER_ATTRIBUTES);
  const euVatNumber = attribute(order, EU_VAT_ATTRIBUTES);
  const paid = order.financial_status === "paid";

  const lines: WebshopLine[] = [
    ...(order.line_items ?? []).map((li) =>
      line(
        "product",
        clean(li.name) ?? clean(li.title) ?? "",
        typeof li.quantity === "number" ? li.quantity : NaN,
        money(li.price),
        discountSum(li.discount_allocations),
        taxSum(li.tax_lines),
        // A gift card is a voucher, not a taxable supply: never guess a rate for it.
        li.gift_card ? null : singleRate(li.tax_lines),
        taxesIncluded,
        clean(li.sku)
      )
    ),
    ...(order.shipping_lines ?? []).map((sl) =>
      line(
        "shipping",
        clean(sl.title) ?? "",
        1,
        money(sl.price),
        discountSum(sl.discount_allocations),
        taxSum(sl.tax_lines),
        singleRate(sl.tax_lines),
        taxesIncluded
      )
    ),
  ];

  const number = clean(order.name)?.replace(/^#/, "") ?? (order.order_number != null ? String(order.order_number) : undefined);
  const codes = (order.discount_codes ?? []).map((d) => clean(d?.code)).filter((c): c is string => !!c);

  return {
    schemaVersion: 1,
    mode: order.test === true ? "test" : "live",
    shop: { platform: "shopify", url: `https://${opts.shopDomain}` },
    order: {
      id: order.id === undefined || order.id === null ? undefined : String(order.id),
      number,
      status: clean(order.financial_status),
      createdAt: order.created_at ?? undefined,
      paidAt: paid ? order.processed_at ?? order.created_at ?? null : null,
      fulfilledAt: null,
      currency: clean(order.currency)?.toUpperCase(),
      pricesIncludeTax: taxesIncluded,
      total: money(order.total_price),
      totalTax: money(order.total_tax),
      customerNote: clean(order.note)?.slice(0, 2000),
    },
    buyer: {
      isCompany: !!company || !!taxNumber || !!euVatNumber,
      companyName: company,
      firstName: clean(billing?.first_name),
      lastName: clean(billing?.last_name),
      taxNumber,
      euVatNumber,
      email: clean(order.email) ?? clean(order.contact_email),
      billing: address(billing),
      shipping: address(order.shipping_address),
    },
    lines,
    discounts: codes.map((code) => ({ code })),
    payment: payment(order.payment_gateway_names),
  };
}
