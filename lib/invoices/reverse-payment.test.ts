import { computeReversedPayment } from "@/lib/invoices/reverse-payment";

const base = {
  status: "paid" as const,
  paidAmount: 1000,
  paidAt: "2026-11-05",
  paymentMethod: "transfer" as const,
  dueDate: "2099-01-01",
};
const now = new Date("2026-12-01");

describe("computeReversedPayment", () => {
  it("restores the exact pre-payment state when back at the prior paid amount", () => {
    const r = computeReversedPayment(base, 1000, 1000, {
      status: "sent",
      paidAmount: 0,
      paidAt: null,
      paymentMethod: null,
    }, now);
    expect(r).toEqual({
      ok: true,
      patch: { status: "sent", paidAmount: 0, paidAt: undefined, paymentMethod: undefined },
    });
  });

  it("re-derives status (keeping paidAt) when other payments happened since", () => {
    const r = computeReversedPayment({ ...base, paidAmount: 1500, status: "paid" }, 1500, 500, {
      status: "sent",
      paidAmount: 0,
      paidAt: null,
      paymentMethod: null,
    }, now);
    expect(r).toMatchObject({ ok: true, patch: { status: "partially_paid", paidAmount: 1000, paidAt: "2026-11-05" } });
  });

  it("re-derives to unpaid/overdue when nothing remains but the snapshot differs", () => {
    const r = computeReversedPayment({ ...base, paidAmount: 300 }, 1000, 300, {
      status: "sent",
      paidAmount: 100,
      paidAt: null,
      paymentMethod: null,
    }, now);
    expect(r).toMatchObject({ ok: true, patch: { paidAmount: 0, status: "unpaid" } });
  });

  it("floors the paid amount at 0", () => {
    const r = computeReversedPayment({ ...base, paidAmount: 0.004 }, 1000, 0.004, undefined, now);
    expect(r).toMatchObject({ ok: true, patch: { paidAmount: 0 } });
  });

  it("refuses a cancelled invoice", () => {
    expect(computeReversedPayment({ ...base, status: "cancelled" }, 1000, 1000, undefined, now)).toEqual({
      ok: false,
      reason: "cancelled",
    });
  });

  it("refuses when less was paid than the amount to reverse", () => {
    expect(computeReversedPayment({ ...base, paidAmount: 400 }, 1000, 500, undefined, now)).toEqual({
      ok: false,
      reason: "paid_amount_too_low",
    });
  });
});
