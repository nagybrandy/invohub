import { parseConfirmInput, parseListQuery, parseRejectInput } from "@/lib/bank/input";

describe("parseConfirmInput", () => {
  it("accepts allocations with decimal-string amounts", () => {
    expect(parseConfirmInput({ allocations: [{ invoiceId: "a", amount: "100.50" }] })).toEqual({
      ok: true,
      allocations: [{ invoiceId: "a", amountMinor: 10050 }],
    });
  });

  it.each([
    [null],
    [{}],
    [{ allocations: [] }],
    [{ allocations: [{ invoiceId: "", amount: "1.00" }] }],
    [{ allocations: [{ invoiceId: "a", amount: 1 }] }],
    [{ allocations: [{ invoiceId: "a", amount: "0" }] }],
    [{ allocations: [{ invoiceId: "a", amount: "-5" }] }],
    [{ allocations: [{ invoiceId: "a", amount: "1.005" }] }],
    [{ allocations: [{ invoiceId: "a", amount: "1" }, { invoiceId: "a", amount: "2" }] }],
    [{ allocations: Array.from({ length: 21 }, (_, i) => ({ invoiceId: `i${i}`, amount: "1" })) }],
  ])("rejects %j", (body) => {
    expect(parseConfirmInput(body).ok).toBe(false);
  });
});

describe("parseRejectInput", () => {
  it("needs an invoice id", () => {
    expect(parseRejectInput({ invoiceId: "x" })).toEqual({ ok: true, invoiceId: "x" });
    expect(parseRejectInput({}).ok).toBe(false);
  });
});

describe("parseListQuery", () => {
  it("clamps limit and validates status", () => {
    const q = parseListQuery(new URL("http://x/api/bank/transactions?status=needs_review&limit=999"));
    expect(q).toEqual({ ok: true, status: "needs_review", importId: undefined, cursor: undefined, limit: 50 });
    expect(parseListQuery(new URL("http://x/?status=bogus")).ok).toBe(false);
    expect(parseListQuery(new URL("http://x/")).ok && (parseListQuery(new URL("http://x/")) as { limit: number }).limit).toBe(50);
  });
});
