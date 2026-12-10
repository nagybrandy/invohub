import { validateWebshopOrder } from "@/lib/webshop/order-schema";
import { orderToInvoice } from "@/lib/webshop/order-to-invoice";
import { huB2bNetCoupon, huB2cGross, testOrderNoTax } from "@/lib/shopify/fixtures";
import { shopifyOrderToWebshopOrder } from "@/lib/shopify/order-to-webshop";

const SHOP = "invohub-demo.myshopify.com";
const ctx = { seller: { vatExempt: false }, taxpayer: null, today: "2026-12-10", connection: { paymentTermDays: 8 } };

function mapped(order = huB2cGross) {
  const body = shopifyOrderToWebshopOrder(order, { shopDomain: SHOP });
  const parsed = validateWebshopOrder(body);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.order;
}

describe("shopifyOrderToWebshopOrder", () => {
  it("maps a gross-priced HU B2C order to net lines that pass the shared validator", () => {
    const o = mapped();
    expect(o).toMatchObject({
      schemaVersion: 1,
      mode: "live",
      shop: { platform: "shopify", url: `https://${SHOP}` },
      order: {
        id: "5550001112223",
        number: "1001",
        currency: "HUF",
        pricesIncludeTax: true,
        total: 13970,
        totalTax: 2970,
        createdAt: "2026-12-10T10:00:00+01:00",
        paidAt: "2026-12-10T10:00:05+01:00",
      },
      buyer: { isCompany: false, firstName: "Anna", lastName: "Kovács", email: "anna@example.com", taxNumber: null },
      payment: { method: "card" },
    });
    expect(o.buyer.billing).toMatchObject({ country: "HU", zip: "1011", city: "Budapest", line1: "Fő utca 1." });
    expect(o.lines).toEqual([
      expect.objectContaining({ type: "product", name: "Bögre - Kék", sku: "MUG-BLUE", quantity: 2, netTotal: 8000, taxTotal: 2160, taxRatePercent: 27 }),
      expect.objectContaining({ type: "shipping", name: "GLS", quantity: 1, netTotal: 3000, taxTotal: 810, taxRatePercent: 27 }),
    ]);
  });

  it("produces an invoice draft whose gross equals the Shopify total (no review reasons)", () => {
    const result = orderToInvoice(mapped(), ctx);
    expect(result.reasons).toEqual([]);
    expect(result.grossTotal).toBe(13970);
    expect(result.invoice.notes).toContain(`#1001 (${SHOP})`);
  });

  it("subtracts line discounts from net-priced lines and reads the adószám from a cart attribute", () => {
    const o = mapped(huB2bNetCoupon);
    expect(o.buyer).toMatchObject({ isCompany: true, companyName: "Példa Kft.", taxNumber: "12345676-2-41" });
    expect(o.lines).toEqual([expect.objectContaining({ netTotal: 9000, taxTotal: 2430, taxRatePercent: 27 })]);
    expect(o.discounts).toEqual([{ code: "TELI10" }]);
    const result = orderToInvoice(o, ctx);
    expect(result.grossTotal).toBe(11430);
    // Unverified adószám keeps it a draft (seller-side NAV lookup decides later).
    expect(result.reasons.map((r) => r.code)).toEqual(["taxNumberUnverified"]);
  });

  it("marks Shopify test orders as test mode and never auto-classifies a gift card's VAT", () => {
    const o = mapped(testOrderNoTax);
    expect(o.mode).toBe("test");
    expect(o.payment).toMatchObject({ method: "other", methodTitle: "bogus" });
    expect(o.lines[0]).toMatchObject({ type: "product", taxTotal: 0, taxRatePercent: null });
    expect(orderToInvoice(o, ctx).reasons.map((r) => r.code)).toContain("unknownVat");
  });

  it("leaves the rate open when a line has several tax lines", () => {
    const order = {
      ...huB2cGross,
      line_items: [
        {
          ...huB2cGross.line_items![0],
          tax_lines: [
            { rate: 0.18, price: "1000.00" },
            { rate: 0.09, price: "1160.00" },
          ],
        },
      ],
    };
    expect(mapped(order).lines[0]).toMatchObject({ taxTotal: 2160, taxRatePercent: null });
  });

  it.each([
    [["manual"], { method: "other", methodTitle: "manual" }],
    [["Bank Deposit"], { method: "transfer" }],
    [["Cash on Delivery (COD)"], { method: "cod" }],
    [["shopify_payments"], { method: "card" }],
    [[], undefined],
  ])("maps payment gateways %j", (gateways, expected) => {
    const o = mapped({ ...huB2cGross, payment_gateway_names: gateways });
    expect(o.payment).toEqual(expected === undefined ? undefined : expect.objectContaining(expected));
  });

  it("does not claim a payment date for an order that is not paid", () => {
    expect(mapped({ ...huB2cGross, financial_status: "pending" }).order.paidAt).toBeNull();
  });

  it("returns something the validator rejects for a payload that is not an order", () => {
    const body = shopifyOrderToWebshopOrder({ id: "x" } as never, { shopDomain: SHOP });
    expect(validateWebshopOrder(body).ok).toBe(false);
  });
});
