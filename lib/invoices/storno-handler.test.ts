// lib/invoices/storno-handler.test.ts
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: jest.fn(),
  createStornoInvoice: jest.fn(),
}));

jest.mock("@/lib/invoices/advance-store", () => ({ findDeductedAdvanceIds: jest.fn() }));

const mockAutoSubmit = jest.fn();
jest.mock("@/lib/nav/auto-submit", () => ({
  autoSubmitToNavOnFinalize: (...args: unknown[]) => mockAutoSubmit(...args),
}));

import { performStorno } from "@/lib/invoices/storno-handler";
import { createStornoInvoice, getInvoiceById } from "@/lib/invoices/service";
import { findDeductedAdvanceIds } from "@/lib/invoices/advance-store";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockGet = getInvoiceById as jest.MockedFunction<typeof getInvoiceById>;
const mockCreateStorno = createStornoInvoice as jest.MockedFunction<typeof createStornoInvoice>;

const mockDeducted = findDeductedAdvanceIds as jest.MockedFunction<typeof findDeductedAdvanceIds>;

describe("performStorno — advance deducted by a final invoice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeducted.mockResolvedValue(new Set());
  });

  it("refuses to storno an advance while a live final invoice deducts it", async () => {
    mockGet.mockResolvedValue(makeInvoice({ id: "adv-1", documentType: "advance", status: "paid" }));
    mockDeducted.mockResolvedValue(new Set(["adv-1"]));
    expect(await performStorno("user-1", "adv-1")).toEqual({ ok: false, reason: "advance_deducted" });
    expect(mockDeducted).toHaveBeenCalledWith("user-1", ["adv-1"]);
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });

  it("allows it once the final invoice was stornoed (store reports no live deduction)", async () => {
    mockGet.mockResolvedValue(makeInvoice({ id: "adv-1", documentType: "advance", status: "paid" }));
    mockCreateStorno.mockResolvedValue(makeInvoice({ id: "s1", documentType: "storno" }));
    mockAutoSubmit.mockResolvedValue(null);
    expect((await performStorno("user-1", "adv-1")).ok).toBe(true);
  });

  it("does not even query for an ordinary invoice", async () => {
    mockGet.mockResolvedValue(makeInvoice({ documentType: "invoice", status: "unpaid" }));
    mockCreateStorno.mockResolvedValue(makeInvoice({ id: "s1", documentType: "storno" }));
    mockAutoSubmit.mockResolvedValue(null);
    await performStorno("user-1", "inv-1");
    expect(mockDeducted).not.toHaveBeenCalled();
  });
});

describe("performStorno", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns not_found for a missing/foreign invoice", async () => {
    mockGet.mockResolvedValue(null);
    const result = await performStorno("user-1", "missing");
    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });

  it("refuses a proforma", async () => {
    mockGet.mockResolvedValue(makeInvoice({ documentType: "proforma", status: "proforma" }));
    const result = await performStorno("user-1", "proforma-1");
    expect(result).toEqual({ ok: false, reason: "proforma" });
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });

  it("refuses an already-cancelled invoice", async () => {
    mockGet.mockResolvedValue(makeInvoice({ status: "cancelled" }));
    const result = await performStorno("user-1", "inv-1");
    expect(result).toEqual({ ok: false, reason: "already_cancelled" });
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });

  it("creates the storno document", async () => {
    const source = makeInvoice({ id: "inv-1" });
    mockGet.mockResolvedValue(source);
    const storno = makeInvoice({ id: "storno-1", documentType: "storno", originalInvoiceId: "inv-1" });
    mockCreateStorno.mockResolvedValue(storno);

    const nav = { outcome: "submitted", submission: null };
    mockAutoSubmit.mockResolvedValue(nav);

    const result = await performStorno("user-1", "inv-1");
    expect(result).toEqual({ ok: true, invoice: storno, nav });
    expect(mockCreateStorno).toHaveBeenCalledWith("user-1", source);
    // the new storno document is reported to NAV (before = null: it's born final)
    expect(mockAutoSubmit).toHaveBeenCalledWith("user-1", null, storno);
  });
});
