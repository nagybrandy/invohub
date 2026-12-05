import { CTX_TODAY, baseOrder } from "@/lib/webshop/fixtures";
import { decideOrder, type DecideContext } from "@/lib/webshop/decide";
import { orderToInvoice } from "@/lib/webshop/order-to-invoice";
import type { WebshopOrderV1 } from "@/lib/webshop/types";

const dctx = (over: Partial<DecideContext> = {}): DecideContext => ({
  autoFinalizeEnabled: true,
  sellerProfileComplete: true,
  today: CTX_TODAY,
  connectionCreatedAt: "2026-01-01T00:00:00Z",
  exchangeRateKnown: true,
  ...over,
});
function run(o: WebshopOrderV1, over: Partial<DecideContext> = {}, vatExempt = false) {
  const mapped = orderToInvoice(o, {
    seller: { vatExempt },
    taxpayer: null,
    today: CTX_TODAY,
    connection: { paymentTermDays: 8 },
  });
  return decideOrder(o, mapped, dctx(over));
}
const codes = (r: ReturnType<typeof run>) => r.reasons.map((x) => x.code);

describe("decideOrder", () => {
  it("finalizes a certain HU B2C order when the gate is on", () => {
    expect(run(baseOrder())).toEqual({ outcome: "finalize", reasons: [] });
  });

  it("is a draft by default: gate off -> autoFinalizeDisabled (non-blocking)", () => {
    const r = run(baseOrder(), { autoFinalizeEnabled: false });
    expect(r.outcome).toBe("draft");
    expect(r.reasons).toEqual([{ code: "autoFinalizeDisabled", blocking: false }]);
  });

  it("EU consumer -> euConsumerOss; EU business -> euBusiness; third country -> thirdCountry", () => {
    const o = baseOrder();
    const de = { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "DE" } } };
    expect(codes(run(de))).toContain("euConsumerOss");
    const deB2b = { ...de, buyer: { ...de.buyer, euVatNumber: "DE1", isCompany: true, companyName: "X" } };
    expect(codes(run(deB2b))).toContain("euBusiness");
    const us = { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "US" } } };
    expect(codes(run(us))).toContain("thirdCountry");
    const noCountry = { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "" } } };
    expect(codes(run(noCountry))).toContain("missingAddress");
  });

  it("a non-HU shipping country blocks finalize even with an HU billing address", () => {
    const o = baseOrder();
    const r = run({ ...o, buyer: { ...o.buyer, shipping: { ...o.buyer.billing, country: "AT" } } });
    expect(r.outcome).toBe("draft");
    expect(codes(r)).toContain("euConsumerOss");
  });

  it("missing address field is blocking", () => {
    const o = baseOrder();
    const r = run({ ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, city: " " } } });
    expect(r.reasons).toContainEqual(expect.objectContaining({ code: "missingAddress", blocking: true }));
  });

  it("an unverified B2B tax number never finalizes", () => {
    const o = baseOrder();
    const r = run({ ...o, buyer: { ...o.buyer, isCompany: true, companyName: "X", taxNumber: "13579246-2-43" } });
    expect(r.outcome).toBe("draft");
    expect(r.reasons.map((x) => x.code).some((c) => c === "taxNumberUnverified" || c === "invalidTaxNumber")).toBe(true);
  });

  it("stale and pre-connection orders -> staleOrder", () => {
    const o = baseOrder({ order: { ...baseOrder().order, fulfilledAt: "2026-11-01T10:00:00Z" } });
    expect(codes(run(o))).toContain("staleOrder");
    expect(codes(run(baseOrder(), { connectionCreatedAt: "2026-12-05T12:00:00Z" }))).toContain("staleOrder");
  });

  it("missing exchange rate / incomplete seller profile", () => {
    expect(codes(run(baseOrder(), { exchangeRateKnown: false }))).toContain("exchangeRateMissing");
    expect(run(baseOrder(), { sellerProfileComplete: false }).reasons).toContainEqual(
      expect.objectContaining({ code: "companyProfileIncomplete", blocking: true })
    );
  });

  it("any negative line keeps the order a draft with an explicit blocking unsupportedOrder reason", () => {
    const base = baseOrder();
    const o = baseOrder({
      order: { ...base.order, total: 12573 },
      lines: [...base.lines, { type: "fee", name: "Jóváírás", quantity: 1, netTotal: -100, taxTotal: -27 }],
    });
    const r = run(o);
    expect(r.outcome).toBe("draft");
    expect(r.reasons).toContainEqual({ code: "unsupportedOrder", blocking: true, lineIndex: 1, detail: { why: "negativeLine" } });
  });

  it("sanity: zero total or no lines -> unsupportedOrder; reports ALL failing rows", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 0, totalTax: 0 },
      lines: [{ type: "shipping", name: "x", quantity: 1, netTotal: 0, taxTotal: 0 }],
    });
    const r = run(o, { autoFinalizeEnabled: false });
    expect(codes(r)).toEqual(expect.arrayContaining(["unsupportedOrder", "autoFinalizeDisabled"]));
  });

  it("propagates mapper reasons (unknownVat) and never finalizes", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 122 },
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 22 }],
    });
    const r = run(o);
    expect(r.outcome).toBe("draft");
    expect(codes(r)).toContain("unknownVat");
  });
});
