import { CTX_TODAY, baseOrder } from "@/lib/webshop/fixtures";
import { orderToInvoice, type MapContext } from "@/lib/webshop/order-to-invoice";
import type { WebshopOrderV1 } from "@/lib/webshop/types";

const ctx = (over: Partial<MapContext> = {}): MapContext => ({
  seller: { vatExempt: false },
  taxpayer: null,
  today: CTX_TODAY,
  connection: { paymentTermDays: 8 },
  ...over,
});
const codes = (r: ReturnType<typeof orderToInvoice>) => r.reasons.map((x) => x.code);

function withCheck(seven: string): string {
  const w = [9, 7, 3, 1, 9, 7, 3];
  const sum = seven.split("").reduce((a, d, i) => a + Number(d) * w[i], 0);
  return seven + String((10 - (sum % 10)) % 10);
}
const COMPANY_TAX = `${withCheck("1357924")}-2-43`;
const NAV_DATA = { name: "NAV NEVE", zipCode: "9999", city: "Máshol", address: "Más u. 1." };

function company(tax: string | null, over: Partial<WebshopOrderV1["buyer"]> = {}): WebshopOrderV1 {
  const o = baseOrder();
  return { ...o, buyer: { ...o.buyer, isCompany: true, companyName: "Minta Kft.", taxNumber: tax, ...over } };
}

describe("orderToInvoice", () => {
  it("maps a HU B2C order with no reasons", () => {
    const r = orderToInvoice(baseOrder(), ctx());
    expect(r.reasons).toEqual([]);
    expect(r.invoice.status).toBe("draft");
    expect(r.invoice.clientName).toBe("Kovács Márta"); // HU name order
    expect(r.invoice.clientTaxNumber).toBeUndefined();
    expect(r.invoice.currency).toBe("HUF");
    expect(r.invoice.exchangeRate).toBeUndefined();
    expect(r.invoice.lineItems).toEqual([
      { description: "Szappan", quantity: 2, unit: "db", unitPrice: 5000, vatRate: 27, vatCategory: "normal" },
    ]);
    expect(r.invoice.fulfillmentDate).toBe("2026-12-05");
    expect(r.invoice.issueDate).toBe(CTX_TODAY);
    expect(r.invoice.notes).toContain("Webshop-rendelés: #1241 (minta-bolt.hu)");
    expect(r.grossTotal).toBeCloseTo(12700);
  });

  it("uses first-last name order for a foreign buyer", () => {
    const o = baseOrder();
    const r = orderToInvoice(
      { ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "DE" } } },
      ctx()
    );
    expect(r.invoice.clientName).toBe("Márta Kovács");
    expect(r.invoice.clientCountry).toBe("DE");
  });

  it("joins address lines", () => {
    const o = baseOrder();
    const r = orderToInvoice({ ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, line2: "2. em." } } }, ctx());
    expect(r.invoice.clientAddress).toBe("Fehérvári út 12. 2. em.");
  });

  it("maps mixed 27/18/5 rates and AAM seller", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 100 + 27 + 100 + 18 + 100 + 5 },
      lines: [
        { type: "product", name: "a", quantity: 1, netTotal: 100, taxTotal: 27 },
        { type: "product", name: "b", quantity: 1, netTotal: 100, taxTotal: 18 },
        { type: "product", name: "c", quantity: 1, netTotal: 100, taxTotal: 5 },
      ],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.lineItems.map((l) => l.vatRate)).toEqual([27, 18, 5]);
    expect(r.reasons).toEqual([]);

    const aam = baseOrder({
      order: { ...baseOrder().order, total: 10000, totalTax: 0 },
      lines: [{ type: "product", name: "a", quantity: 1, netTotal: 10000, taxTotal: 0 }],
    });
    const ra = orderToInvoice(aam, ctx({ seller: { vatExempt: true } }));
    expect(ra.invoice.lineItems[0]).toMatchObject({ vatCategory: "AAM", vatRate: 0 });
    expect(ra.reasons).toEqual([]);
  });

  it("AAM seller with a taxed shop -> blocking vatMismatch", () => {
    const r = orderToInvoice(baseOrder(), ctx({ seller: { vatExempt: true } }));
    expect(r.reasons).toContainEqual(expect.objectContaining({ code: "vatMismatch", blocking: true }));
  });

  it("unknown or zero VAT -> unknownVat (blocking) stored as normal 27", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 122 },
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 22, taxRatePercent: 22 }],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.reasons).toContainEqual(expect.objectContaining({ code: "unknownVat", blocking: true, lineIndex: 0 }));
    expect(r.invoice.lineItems[0]).toMatchObject({ vatCategory: "normal", vatRate: 27 });

    const zero = baseOrder({
      order: { ...baseOrder().order, total: 100 },
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 0 }],
    });
    expect(codes(orderToInvoice(zero, ctx()))).toContain("unknownVat");
  });

  it("shop-declared rate must agree with the implied rate", () => {
    const o = baseOrder({
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 18, taxRatePercent: 27 }],
    });
    expect(codes(orderToInvoice(o, ctx()))).toContain("unknownVat");
  });

  it("shipping: taxed line is added, free shipping is omitted", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 12700 + 1270 },
      lines: [
        ...baseOrder().lines,
        { type: "shipping", name: "GLS", quantity: 1, netTotal: 1000, taxTotal: 270 },
        { type: "shipping", name: "Ingyenes", quantity: 1, netTotal: 0, taxTotal: 0 },
      ],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.lineItems).toHaveLength(2);
    expect(r.invoice.lineItems[1]).toMatchObject({ description: "Szállítási díj – GLS", quantity: 1, unitPrice: 1000 });
    expect(r.reasons).toEqual([]);
  });

  it("positive fee lines are kept; coupons are only listed in notes (no negative line)", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 12700 + 127 },
      lines: [...baseOrder().lines, { type: "fee", name: "Utánvét díja", quantity: 1, netTotal: 100, taxTotal: 27 }],
      discounts: [{ code: "NYAR10", netAmount: 0, taxAmount: 0 }],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.lineItems[1]).toMatchObject({ unitPrice: 100, vatRate: 27 });
    expect(r.invoice.lineItems).toHaveLength(2);
    expect(r.invoice.notes).toContain("Kupon: NYAR10");
    expect(r.reasons).toEqual([]);
  });

  it("negative fee line keeps its VAT rate, reconciles the total and is a negative invoice line", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 12700 - 127 },
      lines: [...baseOrder().lines, { type: "fee", name: "Jóváírás", quantity: 1, netTotal: -100, taxTotal: -27 }],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.lineItems[1]).toMatchObject({ unitPrice: -100, quantity: 1, vatRate: 27 });
    expect(r.grossTotal).toBe(12573);
    expect(r.reasons).toEqual([]);
  });

  it("uneven division falls back to quantity 1 so the invoice adds up", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, total: 1270, totalTax: 270 },
      lines: [{ type: "product", name: "Csavar", quantity: 3, unit: "db", netTotal: 1000, taxTotal: 270 }],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.lineItems[0]).toMatchObject({ quantity: 1, unitPrice: 1000, description: "Csavar (3 db)" });
    expect(r.reasons).toEqual([]);
  });

  it("flags totalMismatch beyond the HUF tolerance, accepts rounding within it", () => {
    const off = baseOrder({ order: { ...baseOrder().order, total: 12750 } });
    expect(orderToInvoice(off, ctx()).reasons).toContainEqual(
      expect.objectContaining({ code: "totalMismatch", blocking: true })
    );
    const near = baseOrder({ order: { ...baseOrder().order, total: 12701 } });
    expect(codes(orderToInvoice(near, ctx()))).not.toContain("totalMismatch");
  });

  it("non-HUF order leaves the exchange rate undefined (server fetches MNB)", () => {
    const o = baseOrder({
      order: { ...baseOrder().order, currency: "EUR", total: 127, totalTax: 27 },
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 27 }],
    });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.currency).toBe("EUR");
    expect(r.invoice.exchangeRate).toBeUndefined();
    expect(codes(r)).not.toContain("totalMismatch");
  });

  it("payment: paid status only from paidAt; cod becomes 'other' with a note", () => {
    const paid = orderToInvoice(baseOrder(), ctx());
    expect(paid.markPaidAt).toBe("2026-12-05");
    expect(paid.invoice.dueDate).toBe(CTX_TODAY);
    expect(paid.invoice.paymentMethod).toBe("card");

    const cod = baseOrder({
      order: { ...baseOrder().order, paidAt: null },
      payment: { method: "cod", methodTitle: "Utánvét" },
    });
    const r = orderToInvoice(cod, ctx());
    expect(r.markPaidAt).toBeNull();
    expect(r.invoice.paymentMethod).toBe("other");
    expect(r.invoice.dueDate).toBe("2026-12-13");
    expect(r.invoice.notes).toContain("Fizetési mód: utánvét");
  });

  it("converts instants to Budapest dates and falls back to paidAt for fulfillment", () => {
    const o = baseOrder({ order: { ...baseOrder().order, fulfilledAt: null, paidAt: "2026-12-04T23:30:00Z" } });
    const r = orderToInvoice(o, ctx());
    expect(r.invoice.fulfillmentDate).toBe("2026-12-05"); // 00:30 CET
    expect(r.markPaidAt).toBe("2026-12-05");
  });

  it("missing or future fulfillment -> blocking missingFulfillmentDate", () => {
    const none = baseOrder({ order: { ...baseOrder().order, fulfilledAt: null, paidAt: null } });
    expect(orderToInvoice(none, ctx()).reasons).toContainEqual(
      expect.objectContaining({ code: "missingFulfillmentDate", blocking: true })
    );
    const future = baseOrder({ order: { ...baseOrder().order, fulfilledAt: "2026-12-20T10:00:00Z" } });
    expect(codes(orderToInvoice(future, ctx()))).toContain("missingFulfillmentDate");
  });

  describe("B2B / tax number", () => {
    it("verified company: takes NAV name and address", () => {
      const r = orderToInvoice(
        company(COMPANY_TAX),
        ctx({ taxpayer: { status: "valid", incorporation: "ORGANIZATION", name: "Minta Kereskedelmi Kft.", zipCode: "1051", city: "Budapest", address: "Váci u. 1." } })
      );
      expect(r.invoice.clientName).toBe("Minta Kereskedelmi Kft.");
      expect(r.invoice.clientTaxNumber).toBe(COMPANY_TAX);
      expect(r.invoice.clientZipCode).toBe("1051");
      expect(r.invoice.clientAddress).toBe("Váci u. 1.");
      expect(r.reasons).toEqual([]);
    });

    it.each([["SELF_EMPLOYED"], ["TAXABLE_PERSON"], ["SOMETHING_NEW"], [undefined]])(
      "incorporation %s: validates only and keeps the shop's name and address (fail closed)",
      (incorporation) => {
        const r = orderToInvoice(
          company(COMPANY_TAX, { companyName: "Kovács Márta e.v." }),
          ctx({ taxpayer: { status: "valid", incorporation, ...NAV_DATA } })
        );
        expect(r.invoice.clientName).toBe("Kovács Márta e.v.");
        expect(r.invoice.clientZipCode).toBe("1117");
        expect(r.invoice.clientAddress).toBe("Fehérvári út 12.");
        expect(r.reasons).toEqual([]);
      }
    );

    it("unverified / invalid / malformed numbers produce reasons and keep typed data", () => {
      const unverified = orderToInvoice(company(COMPANY_TAX), ctx({ taxpayer: null }));
      expect(codes(unverified)).toEqual(["taxNumberUnverified"]);
      expect(unverified.invoice.clientName).toBe("Minta Kft.");

      expect(codes(orderToInvoice(company(COMPANY_TAX), ctx({ taxpayer: { status: "invalid" } })))).toEqual(["invalidTaxNumber"]);
      expect(codes(orderToInvoice(company("123"), ctx()))).toEqual(["invalidTaxNumber"]);
      expect(codes(orderToInvoice(company(null), ctx()))).toEqual(["invalidTaxNumber"]);
    });

    it("a private person with a tax number is treated as B2B", () => {
      const o = baseOrder();
      const r = orderToInvoice({ ...o, buyer: { ...o.buyer, taxNumber: COMPANY_TAX } }, ctx({ taxpayer: null }));
      expect(r.isB2B).toBe(true);
      expect(codes(r)).toContain("taxNumberUnverified");
    });

    it("EU B2B keeps the EU VAT number and no HU tax number check", () => {
      const o = company(null, { euVatNumber: "DE123456789" });
      const r = orderToInvoice(o, ctx());
      expect(r.invoice.clientEuVatNumber).toBe("DE123456789");
      expect(codes(r)).not.toContain("invalidTaxNumber");
    });

    it("HU buyer with only a HU EU VAT number goes to review: a domestic invoice needs the adószám", () => {
      const r = orderToInvoice(company(null, { euVatNumber: `HU${withCheck("1357924")}` }), ctx());
      expect(r.isB2B).toBe(true);
      expect(r.invoice.clientEuVatNumber).toBe(`HU${withCheck("1357924")}`);
      expect(r.invoice.clientTaxNumber).toBeUndefined();
      expect(r.reasons).toContainEqual({ code: "domesticTaxNumberMissing", blocking: false });
    });

    it("a HU adószám next to an EU VAT number is still checked and kept on the invoice", () => {
      const r = orderToInvoice(
        company(COMPANY_TAX, { euVatNumber: `HU${withCheck("1357924")}` }),
        ctx({ taxpayer: { status: "valid", incorporation: "ORGANIZATION", ...NAV_DATA } })
      );
      expect(r.invoice.clientTaxNumber).toBe(COMPANY_TAX);
      expect(r.invoice.clientEuVatNumber).toBe(`HU${withCheck("1357924")}`);
      expect(r.invoice.clientName).toBe("NAV NEVE");
      expect(r.reasons).toEqual([]);
    });

    it("a foreign EU buyer with an EU VAT number does not need a HU adószám", () => {
      const o = company(null, { euVatNumber: "ATU12345678" });
      const r = orderToInvoice({ ...o, buyer: { ...o.buyer, billing: { ...o.buyer.billing, country: "AT" } } }, ctx());
      expect(codes(r)).not.toContain("domesticTaxNumberMissing");
      expect(codes(r)).not.toContain("invalidTaxNumber");
    });

    it("private persons are never looked up (taxpayer data ignored for B2C)", () => {
      const r = orderToInvoice(baseOrder(), ctx({ taxpayer: { status: "valid", name: "X", city: "Y" } }));
      expect(r.invoice.clientName).toBe("Kovács Márta");
    });
  });

  it("is deterministic", () => {
    expect(orderToInvoice(baseOrder(), ctx())).toEqual(orderToInvoice(baseOrder(), ctx()));
  });
});
