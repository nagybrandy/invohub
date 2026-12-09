// Seeded-generator property tests (no fast-check dependency): an order that
// is not positively certain must never auto-finalize.
import { CTX_TODAY, baseOrder } from "@/lib/webshop/fixtures";
import { autoFinalizeGateOpen, decideOrder, type DecideContext } from "@/lib/webshop/decide";
import { orderToInvoice, type MapContext } from "@/lib/webshop/order-to-invoice";
import type { TaxpayerCheck, WebshopOrderV1 } from "@/lib/webshop/types";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const COUNTRIES = ["HU", "HU", "HU", "DE", "AT", "US", "", "xx", "FR", "GB"];
const RATES = [0, 5, 18, 19, 20, 21, 22, 25, 27, 27, 27];
const TAXNUMS = [null, null, "13579246-2-43", "abc", "83579246-1-23"];

function genOrder(r: Rng): WebshopOrderV1 {
  const lines = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => {
    const rate = pick(r, RATES);
    const net = pick(r, [0, 100, 1000, 2500, 9999]);
    const qty = 1 + Math.floor(r() * 3);
    return {
      type: i === 0 ? ("product" as const) : pick(r, ["product", "shipping", "fee"] as const),
      name: `l${i}`,
      quantity: qty,
      netTotal: net,
      taxTotal: Math.round(net * rate) / 100,
      taxRatePercent: r() < 0.5 ? rate : null,
    };
  });
  const net = lines.reduce((a, l) => a + l.netTotal, 0);
  const tax = lines.reduce((a, l) => a + l.taxTotal, 0);
  const addr = (c: string) => ({
    country: c,
    zip: r() < 0.9 ? "1117" : "",
    city: r() < 0.9 ? "Budapest" : " ",
    line1: r() < 0.9 ? "Fő u. 1." : "",
  });
  const company = r() < 0.3;
  const fulfilled = pick(r, ["2026-12-05T10:00:00Z", "2026-11-01T10:00:00Z", "2026-12-30T10:00:00Z", null]);
  return baseOrder({
    order: {
      ...baseOrder().order,
      total: net + tax + (r() < 0.2 ? 50 : 0),
      totalTax: tax,
      fulfilledAt: fulfilled,
      paidAt: pick(r, ["2026-12-05T09:00:00Z", null]),
      currency: pick(r, ["HUF", "HUF", "EUR"]),
    },
    buyer: {
      isCompany: company,
      companyName: company ? "Cég Kft." : undefined,
      firstName: "A",
      lastName: "B",
      taxNumber: pick(r, TAXNUMS),
      billing: addr(pick(r, COUNTRIES)),
      shipping: r() < 0.3 ? addr(pick(r, COUNTRIES)) : null,
    },
    lines,
  });
}

function genCtx(r: Rng) {
  const map: MapContext = {
    seller: { vatExempt: r() < 0.15 },
    taxpayer: pick<TaxpayerCheck | null>(r, [null, { status: "invalid" }, { status: "valid", name: "N" }]),
    today: CTX_TODAY,
    connection: { paymentTermDays: 8 },
  };
  const dec: DecideContext = {
    autoFinalizeEnabled: r() < 0.8,
    sellerProfileComplete: r() < 0.9,
    today: CTX_TODAY,
    connectionCreatedAt: pick(r, ["2026-01-01T00:00:00Z", "2026-12-06T00:00:00Z"]),
    exchangeRateKnown: r() < 0.9,
  };
  return { map, dec };
}

// Independent oracle written from spec section 4 (does not call decideOrder).
function isCertain(o: WebshopOrderV1, c: ReturnType<typeof genCtx>): boolean {
  const full = (a: { country?: string; zip?: string; city?: string; line1?: string } | null | undefined) =>
    !!a && !!a.zip?.trim() && !!a.city?.trim() && !!a.line1?.trim();
  if (!c.dec.autoFinalizeEnabled || !c.dec.sellerProfileComplete || !c.dec.exchangeRateKnown) return false;
  if (o.buyer.billing?.country !== "HU" || !full(o.buyer.billing)) return false;
  if (o.buyer.shipping && o.buyer.shipping.country !== "HU") return false;
  if (o.buyer.isCompany || o.buyer.taxNumber) {
    if (c.map.taxpayer?.status !== "valid") return false;
  }
  if (Date.parse(o.order.createdAt) < Date.parse(c.dec.connectionCreatedAt)) return false;
  if (o.order.currency !== "HUF" && !c.dec.exchangeRateKnown) return false;
  return true;
}

const N = 3000;

describe("decideOrder properties", () => {
  const cases = (() => {
    const r = mulberry32(20261205);
    return Array.from({ length: N }, () => ({ o: genOrder(r), c: genCtx(r) }));
  })();

  it("P6: mapper is total and deterministic", () => {
    for (const { o, c } of cases) {
      const a = orderToInvoice(o, c.map);
      expect(orderToInvoice(o, c.map)).toEqual(a);
    }
  });

  it("P1/P2/P3: finalize implies the independent oracle; non-HU or unverified B2B never finalizes", () => {
    let finalized = 0;
    for (const { o, c } of cases) {
      const d = decideOrder(o, orderToInvoice(o, c.map), c.dec);
      if (d.outcome === "finalize") {
        finalized += 1;
        expect(isCertain(o, c)).toBe(true);
        expect(d.reasons).toEqual([]);
      }
      if (o.buyer.billing?.country !== "HU" || (o.buyer.shipping && o.buyer.shipping.country !== "HU")) {
        expect(d.outcome).toBe("draft");
      }
      if ((o.buyer.isCompany || o.buyer.taxNumber) && c.map.taxpayer?.status !== "valid") {
        expect(d.outcome).toBe("draft");
      }
    }
    expect(finalized).toBeGreaterThan(0); // the generator does reach the finalize path
  });

  it("P8: mapped lines only ever use normal or AAM", () => {
    for (const { o, c } of cases) {
      for (const l of orderToInvoice(o, c.map).invoice.lineItems) {
        expect(["normal", "AAM"]).toContain(l.vatCategory);
      }
    }
  });

  it("P4: single faults on a finalizing order always yield a draft with the matching reason", () => {
    const o = baseOrder();
    const map: MapContext = { seller: { vatExempt: false }, taxpayer: null, today: CTX_TODAY, connection: { paymentTermDays: 8 } };
    const dec: DecideContext = {
      autoFinalizeEnabled: true,
      sellerProfileComplete: true,
      today: CTX_TODAY,
      connectionCreatedAt: "2026-01-01T00:00:00Z",
      exchangeRateKnown: true,
    };
    expect(decideOrder(o, orderToInvoice(o, map), dec).outcome).toBe("finalize");
    const faults: [string, WebshopOrderV1, Partial<DecideContext>, string][] = [
      ["blank zip", { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, zip: "" } } }, {}, "missingAddress"],
      ["DE", { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "DE" } } }, {}, "euConsumerOss"],
      ["total +10", { ...o, order: { ...o.order, total: o.order.total + 10 } }, {}, "totalMismatch"],
      ["no dates", { ...o, order: { ...o.order, fulfilledAt: null, paidAt: null } }, {}, "missingFulfillmentDate"],
      ["tax tweak", { ...o, lines: [{ ...o.lines[0], taxTotal: 2000 }] }, {}, "unknownVat"],
      ["gate off", o, { autoFinalizeEnabled: false }, "autoFinalizeDisabled"],
    ];
    for (const [name, order, over, code] of faults) {
      const d = decideOrder(order, orderToInvoice(order, map), { ...dec, ...over });
      expect([name, d.outcome]).toEqual([name, "draft"]);
      expect(d.reasons.map((x) => x.code)).toContain(code);
    }
  });
});

describe("autoFinalizeGateOpen", () => {
  it("is off unless explicitly enabled", () => {
    expect(autoFinalizeGateOpen({})).toBe(false);
    expect(autoFinalizeGateOpen({ WEBSHOP_AUTO_FINALIZE_ENABLED: "" })).toBe(false);
    expect(autoFinalizeGateOpen({ WEBSHOP_AUTO_FINALIZE_ENABLED: "false" })).toBe(false);
    expect(autoFinalizeGateOpen({ WEBSHOP_AUTO_FINALIZE_ENABLED: "true" })).toBe(true);
  });
});
