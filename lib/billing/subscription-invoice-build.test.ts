import { buildSubscriptionInvoice, netFromGross, type SubscriptionBuyer } from "@/lib/billing/subscription-invoice-build";

const ENV = { STRIPE_PRICE_PRO_MONTHLY: "price_pro_m", STRIPE_PRICE_ALAP_YEARLY: "price_alap_y" };

// 2026-12-10 23:30 UTC = 2026-12-11 00:30 in Budapest.
const PAID_AT = Date.UTC(2026, 11, 10, 23, 30) / 1000;
const PERIOD_START = Date.UTC(2026, 11, 10, 23, 30) / 1000;
const PERIOD_END = Date.UTC(2027, 0, 10, 23, 30) / 1000;

const stripeInvoice = (over: Record<string, unknown> = {}) => ({
  id: "in_1",
  livemode: false,
  currency: "huf",
  // Stripe reports HUF in two-decimal units: 7 607,00 Ft.
  amount_paid: 760700,
  status_transitions: { paid_at: PAID_AT },
  lines: {
    data: [{ pricing: { price_details: { price: "price_pro_m" } }, period: { start: PERIOD_START, end: PERIOD_END } }],
  },
  ...over,
});

const company: SubscriptionBuyer = {
  name: "Minta Mária EV",
  taxNumber: "12345678-1-42",
  zipCode: "1111",
  city: "Budapest",
  address: "Fő utca 1.",
  country: "HU",
};

describe("netFromGross (27%)", () => {
  it("finds the whole-forint net whose 27% gross is exactly the amount paid", () => {
    expect(netFromGross(7607)).toBe(5990);
    expect(netFromGross(3797)).toBe(2990);
    for (const gross of [1, 100, 1001, 15227, 151973]) {
      const net = netFromGross(gross);
      expect(Math.round(net * 1.27)).toBe(gross);
    }
  });
});

describe("buildSubscriptionInvoice", () => {
  it("builds a paid-by-card 27% invoice for the subscriber, net from the gross paid", () => {
    const r = buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: company, env: ENV });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input).toEqual(
      expect.objectContaining({
        documentType: "invoice",
        status: "draft",
        currency: "HUF",
        clientName: "Minta Mária EV",
        clientTaxNumber: "12345678-1-42",
        clientZipCode: "1111",
        clientCity: "Budapest",
        clientAddress: "Fő utca 1.",
        clientCountry: "HU",
        paymentMethod: "card",
        // Paid before the period and before the invoice: teljesítés = the payment day (Budapest).
        fulfillmentDate: "2026-12-11",
        dueDate: "2026-12-11",
      })
    );
    expect(r.input.lineItems).toEqual([
      {
        description: "InvoHub Pro előfizetés (havi), 2026.12.11–2027.01.11.",
        quantity: 1,
        unit: "hó",
        unitPrice: 5990,
        vatRate: 27,
        vatCategory: "normal",
      },
    ]);
    expect(r.input.notes).toContain("bankkártyával kiegyenlítve");
    expect(r.input.notes).toContain("in_1");
    expect(r.paidAt).toBe("2026-12-10T23:30:00.000Z");
  });

  it("names a yearly plan with the 'év' unit, and tolerates the classic price field", () => {
    const r = buildSubscriptionInvoice({
      stripeInvoice: stripeInvoice({ amount_paid: 3797300, lines: { data: [{ price: { id: "price_alap_y" }, period: { start: PERIOD_START, end: PERIOD_END } }] } }),
      buyer: company,
      env: ENV,
    });
    expect(r.ok && r.input.lineItems[0]).toEqual(expect.objectContaining({ description: expect.stringContaining("InvoHub Alap előfizetés (éves)"), unit: "év", unitPrice: 29900 }));
  });

  it("falls back to a generic line for an unknown price", () => {
    const r = buildSubscriptionInvoice({ stripeInvoice: stripeInvoice({ lines: { data: [] } }), buyer: company, env: ENV });
    expect(r.ok && r.input.lineItems[0].description).toBe("InvoHub előfizetési díj");
  });

  it("a buyer without a tax number is invoiced as a private person (no tax number sent)", () => {
    const r = buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: { ...company, taxNumber: undefined }, env: ENV });
    expect(r.ok && r.input.clientTaxNumber).toBeUndefined();
  });

  it("an empty country counts as Hungary", () => {
    const r = buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: { ...company, country: undefined }, env: ENV });
    expect(r.ok && r.input.clientCountry).toBe("HU");
  });

  it.each([
    ["nothing was paid", { amount_paid: 0 }, company, "nothingPaid"],
    ["a non-HUF currency", { currency: "eur" }, company, "unsupportedCurrency"],
    ["no paid date", { status_transitions: {} }, company, "notPaid"],
  ])("refuses %s", (_label, over, buyer, reason) => {
    expect(buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(over), buyer, env: ENV })).toEqual({ ok: false, reason });
  });

  it("needs review for a buyer outside Hungary (reverse charge is not automated)", () => {
    expect(buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: { ...company, country: "AT" }, env: ENV })).toEqual({ ok: false, reason: "foreignBuyer" });
  });

  it("needs review when the buyer has no name or full address", () => {
    expect(buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: null, env: ENV })).toEqual({ ok: false, reason: "buyerIncomplete" });
    expect(buildSubscriptionInvoice({ stripeInvoice: stripeInvoice(), buyer: { ...company, city: " " }, env: ENV })).toEqual({ ok: false, reason: "buyerIncomplete" });
  });
});
