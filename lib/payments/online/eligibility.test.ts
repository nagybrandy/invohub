import { onlinePayability, toStripeAmount } from "@/lib/payments/online/eligibility";
import type { Invoice } from "@/lib/invoices/types";

type Inv = Parameters<typeof onlinePayability>[0];
const line = (unitPrice: number, quantity = 1) =>
  ({ id: "l", description: "x", quantity, unitPrice, vatRate: 27, vatCategory: "normal" }) as Invoice["lineItems"][number];
const inv = (over: Partial<Inv> = {}): Inv => ({
  status: "unpaid",
  documentType: "invoice",
  currency: "HUF",
  lineItems: [line(10000)],
  paidAmount: undefined,
  ...over,
});

describe("onlinePayability", () => {
  it("charges the full gross total of an unpaid invoice", () => {
    expect(onlinePayability(inv())).toEqual({ ok: true, amount: 12700, currency: "HUF" });
  });

  it("charges only the outstanding part of a partially paid invoice", () => {
    expect(onlinePayability(inv({ status: "partially_paid", paidAmount: 2700 }))).toEqual({ ok: true, amount: 10000, currency: "HUF" });
  });

  it("allows overdue invoices, díjbekérők and előlegszámlák", () => {
    expect(onlinePayability(inv({ status: "overdue" })).ok).toBe(true);
    expect(onlinePayability(inv({ status: "proforma", documentType: "proforma" })).ok).toBe(true);
    expect(onlinePayability(inv({ documentType: "advance" })).ok).toBe(true);
  });

  it.each([
    [{ status: "paid" }, "paid"],
    [{ status: "cancelled" }, "cancelled"],
    [{ status: "draft" }, "notIssued"],
    [{ documentType: "storno" }, "documentType"],
    [{ documentType: "modify" }, "documentType"],
    [{ currency: "JPY" }, "currency"],
    [{ paidAmount: 12700, status: "partially_paid" }, "nothingDue"],
    [{ lineItems: [line(-500)] }, "nothingDue"],
  ] as const)("refuses %p (%s)", (over, reason) => {
    expect(onlinePayability(inv(over as Partial<Inv>))).toEqual({ ok: false, reason });
  });
});

describe("toStripeAmount", () => {
  it("sends HUF with two decimals, like EUR", () => {
    expect(toStripeAmount(9505, "HUF")).toBe(950500);
    expect(toStripeAmount(12.34, "eur")).toBe(1234);
  });

  it("refuses unsupported currencies", () => {
    expect(() => toStripeAmount(1, "JPY")).toThrow();
  });
});
