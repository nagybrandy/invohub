// lib/webshop/order-schema.ts
// Hand-written validator for POST /api/v1/webshop/orders (schemaVersion 1).
// Only structural problems are errors; business problems (incomplete address,
// unknown VAT, ...) are handled later as a draft with review reasons.
import { isCurrencyCode } from "@/lib/currency/currencies";
import type { WebshopAddress, WebshopLine, WebshopOrderV1 } from "@/lib/webshop/types";

export const MAX_WEBSHOP_BODY_BYTES = 256 * 1024;

export type ValidationError = { path: string; message: string };
export type ValidateResult =
  | { ok: true; order: WebshopOrderV1 }
  | { ok: false; errors: ValidationError[]; unsupportedSchemaVersion?: boolean };

const MAX_AMOUNT = 1e9;
const MAX_QUANTITY = 1e6;
const MAX_COUPONS = 20;
const MAX_COUPON_CODE = 64;
// Negative values are invalid except on fee lines: coupons are already inside the line totals.
const MONEY = { min: 0, max: MAX_AMOUNT } as const;
// Only fee lines may be negative (store credit, negative fees); the decision
// step keeps any order with a negative line a draft.
const FEE_MONEY = { min: -MAX_AMOUNT, max: MAX_AMOUNT } as const;
const ORDER_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const OFFSET_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const LINE_TYPES = ["product", "shipping", "fee"] as const;
const PAYMENT_METHODS = ["card", "transfer", "cod", "cash", "other"] as const;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

export function validateWebshopOrder(body: unknown): ValidateResult {
  const errors: ValidationError[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });

  if (!isRec(body)) return { ok: false, errors: [{ path: "", message: "Body must be a JSON object." }] };
  if (body.schemaVersion !== 1) {
    return {
      ok: false,
      unsupportedSchemaVersion: true,
      errors: [{ path: "schemaVersion", message: "schemaVersion must be 1." }],
    };
  }
  if (body.mode !== "live" && body.mode !== "test") err("mode", 'mode must be "live" or "test".');

  const str = (v: unknown, path: string, max = 255, required = false): string | undefined => {
    if (v === undefined || v === null) {
      if (required) err(path, "Required.");
      return undefined;
    }
    if (typeof v !== "string") {
      err(path, "Must be a string.");
      return undefined;
    }
    const t = v.trim();
    if (t.length > max) err(path, `Must be at most ${max} characters.`);
    if (required && !t) err(path, "Required.");
    return t;
  };
  const num = (v: unknown, path: string, opts: { min?: number; gt?: number; max?: number } = {}): number => {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      err(path, "Must be a finite number.");
      return 0;
    }
    if (opts.min !== undefined && v < opts.min) err(path, `Must be >= ${opts.min}.`);
    if (opts.max !== undefined && v > opts.max) err(path, `Must be <= ${opts.max}.`);
    if (opts.gt !== undefined && v <= opts.gt) err(path, `Must be > ${opts.gt}.`);
    return v;
  };
  const date = (v: unknown, path: string, required: boolean): string | null | undefined => {
    if (v === undefined || v === null) {
      if (required) err(path, "Required.");
      return v as null | undefined;
    }
    if (typeof v !== "string" || !OFFSET_DATETIME.test(v) || Number.isNaN(Date.parse(v))) {
      err(path, "Must be an ISO 8601 datetime with an offset.");
      return undefined;
    }
    return v;
  };
  const address = (v: unknown, path: string): WebshopAddress | null | undefined => {
    if (v === undefined || v === null) return v as null | undefined;
    if (!isRec(v)) {
      err(path, "Must be an object or null.");
      return undefined;
    }
    return {
      country: str(v.country, `${path}.country`, 8),
      zip: str(v.zip, `${path}.zip`, 32),
      city: str(v.city, `${path}.city`),
      line1: str(v.line1, `${path}.line1`),
      line2: str(v.line2, `${path}.line2`),
    };
  };

  // order
  const o = isRec(body.order) ? body.order : (err("order", "Required object."), {} as Rec);
  const orderId = str(o.id, "order.id", 64, true);
  if (orderId && !ORDER_ID.test(orderId)) err("order.id", "Must match ^[A-Za-z0-9_.:-]{1,64}$.");
  const currency = str(o.currency, "order.currency", 3, true);
  if (currency && !isCurrencyCode(currency)) err("order.currency", "Unsupported currency code.");
  const order: WebshopOrderV1["order"] = {
    id: orderId ?? "",
    number: str(o.number, "order.number", 64),
    status: str(o.status, "order.status", 64),
    createdAt: date(o.createdAt, "order.createdAt", true) ?? "",
    paidAt: date(o.paidAt, "order.paidAt", false),
    fulfilledAt: date(o.fulfilledAt, "order.fulfilledAt", false),
    currency: currency ?? "",
    pricesIncludeTax: typeof o.pricesIncludeTax === "boolean" ? o.pricesIncludeTax : undefined,
    total: num(o.total, "order.total", MONEY),
    totalTax: num(o.totalTax, "order.totalTax", MONEY),
    customerNote: str(o.customerNote, "order.customerNote", 2000),
  };

  // buyer
  const b = isRec(body.buyer) ? body.buyer : (err("buyer", "Required object."), {} as Rec);
  if (typeof b.isCompany !== "boolean") err("buyer.isCompany", "Must be a boolean.");
  const buyer: WebshopOrderV1["buyer"] = {
    isCompany: b.isCompany === true,
    companyName: str(b.companyName, "buyer.companyName", 500),
    firstName: str(b.firstName, "buyer.firstName"),
    lastName: str(b.lastName, "buyer.lastName"),
    taxNumber: str(b.taxNumber, "buyer.taxNumber", 64) ?? null,
    euVatNumber: str(b.euVatNumber, "buyer.euVatNumber", 64) ?? null,
    email: str(b.email, "buyer.email"),
    billing: address(b.billing, "buyer.billing"),
    shipping: address(b.shipping, "buyer.shipping"),
  };

  // lines
  const lines: WebshopLine[] = [];
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 200) {
    err("lines", "Must contain 1 to 200 lines.");
  } else {
    body.lines.forEach((raw, i) => {
      const p = `lines[${i}]`;
      if (!isRec(raw)) return err(p, "Must be an object.");
      const type = LINE_TYPES.find((t) => t === raw.type);
      if (!type) err(`${p}.type`, "Must be product, shipping or fee.");
      const quantity = type === "product" ? num(raw.quantity, `${p}.quantity`, { gt: 0, max: MAX_QUANTITY }) : 1;
      lines.push({
        type: type ?? "product",
        name: str(raw.name, `${p}.name`, 500, true) ?? "",
        sku: str(raw.sku, `${p}.sku`),
        quantity,
        unit: str(raw.unit, `${p}.unit`, 32),
        netTotal: num(raw.netTotal, `${p}.netTotal`, type === "fee" ? FEE_MONEY : MONEY),
        taxTotal: num(raw.taxTotal, `${p}.taxTotal`, type === "fee" ? FEE_MONEY : MONEY),
        netSubtotal: typeof raw.netSubtotal === "number" && Number.isFinite(raw.netSubtotal) ? raw.netSubtotal : undefined,
        taxRatePercent: typeof raw.taxRatePercent === "number" ? raw.taxRatePercent : null,
      });
    });
  }

  if (Array.isArray(body.discounts) && body.discounts.length > MAX_COUPONS) {
    err("discounts", `At most ${MAX_COUPONS} coupon codes.`);
  }
  const discounts = Array.isArray(body.discounts)
    ? body.discounts.slice(0, MAX_COUPONS).filter(isRec).map((d, i) => ({
        code: str(d.code, `discounts[${i}].code`, MAX_COUPON_CODE) ?? "",
        netAmount: typeof d.netAmount === "number" && Number.isFinite(d.netAmount) ? d.netAmount : undefined,
        taxAmount: typeof d.taxAmount === "number" && Number.isFinite(d.taxAmount) ? d.taxAmount : undefined,
      }))
    : [];

  let payment: WebshopOrderV1["payment"];
  if (isRec(body.payment)) {
    const m = PAYMENT_METHODS.find((x) => x === (body.payment as Rec).method);
    payment = {
      method: m ?? "other",
      methodTitle: str((body.payment as Rec).methodTitle, "payment.methodTitle"),
      transactionId: str((body.payment as Rec).transactionId, "payment.transactionId"),
    };
  }

  if (errors.length) return { ok: false, errors };

  const shop = isRec(body.shop)
    ? { platform: str(body.shop.platform, "shop.platform", 64), url: str(body.shop.url, "shop.url", 255), pluginVersion: str(body.shop.pluginVersion, "shop.pluginVersion", 64) }
    : undefined;

  return {
    ok: true,
    order: {
      schemaVersion: 1,
      mode: body.mode as "live" | "test",
      force: body.force === true,
      shop,
      order,
      buyer,
      lines,
      discounts,
      payment,
    },
  };
}
