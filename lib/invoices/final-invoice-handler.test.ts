// lib/invoices/final-invoice-handler.test.ts
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: jest.fn(),
  upsertInvoice: jest.fn(),
}));
jest.mock("@/lib/invoices/advance-store", () => ({
  findDeductedAdvanceIds: jest.fn(),
  listOpenAdvances: jest.fn(),
}));

import { AdvanceDeductionError } from "@/lib/invoices/advance-guard";
import { listOpenAdvanceOffers, performCreateFinalInvoice } from "@/lib/invoices/final-invoice-handler";
import { findDeductedAdvanceIds, listOpenAdvances } from "@/lib/invoices/advance-store";
import { getInvoiceById, upsertInvoice } from "@/lib/invoices/service";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";

const mockGet = getInvoiceById as jest.MockedFunction<typeof getInvoiceById>;
const mockUpsert = upsertInvoice as jest.MockedFunction<typeof upsertInvoice>;
const mockDeducted = findDeductedAdvanceIds as jest.MockedFunction<typeof findDeductedAdvanceIds>;
const mockOpen = listOpenAdvances as jest.MockedFunction<typeof listOpenAdvances>;

const advance = (over = {}) =>
  makeInvoice({
    id: "adv-1",
    invoiceNumber: "ELO-2026-00001",
    documentType: "advance",
    status: "paid",
    clientId: "c1",
    lineItems: [makeLineItem({ id: "al", quantity: 1, unitPrice: 100000 })],
    ...over,
  });

describe("performCreateFinalInvoice", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDeducted.mockResolvedValue(new Set());
    mockUpsert.mockImplementation(async (_user, inv) => inv);
  });

  it("returns not_found for a missing or foreign advance (user-scoped load)", async () => {
    mockGet.mockResolvedValue(null);
    expect(await performCreateFinalInvoice("user-2", "adv-1")).toEqual({ ok: false, reason: "not_found" });
    expect(mockGet).toHaveBeenCalledWith("user-2", "adv-1");
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("refuses a document that is not an issued advance", async () => {
    mockGet.mockResolvedValue(advance({ documentType: "invoice" }));
    expect(await performCreateFinalInvoice("u1", "adv-1")).toEqual({ ok: false, reason: "notAdvance" });
    mockGet.mockResolvedValue(advance({ status: "draft", invoiceNumber: "" }));
    expect(await performCreateFinalInvoice("u1", "adv-1")).toEqual({ ok: false, reason: "notIssued" });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("creates a draft invoice that deducts the advance", async () => {
    mockGet.mockResolvedValue(advance());
    const result = await performCreateFinalInvoice("u1", "adv-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.invoice.documentType).toBe("invoice");
    expect(result.invoice.status).toBe("draft");
    expect(result.invoice.lineItems.filter((l) => l.advanceDeduction)).toHaveLength(1);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });

  it("blocks a second deduction of the same advance", async () => {
    mockGet.mockResolvedValue(advance());
    mockDeducted.mockResolvedValue(new Set(["adv-1"]));
    expect(await performCreateFinalInvoice("u1", "adv-1")).toEqual({
      ok: false,
      reason: "already_deducted",
      advanceInvoiceIds: ["adv-1"],
    });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("adds further advances of the same partner and currency", async () => {
    const second = advance({ id: "adv-2", invoiceNumber: "ELO-2026-00002" });
    mockGet.mockImplementation(async (_u, id) => (id === "adv-1" ? advance() : id === "adv-2" ? second : null));
    const result = await performCreateFinalInvoice("u1", "adv-1", ["adv-2", "adv-1"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.invoice.lineItems.filter((l) => l.advanceDeduction)).toHaveLength(2);
  });

  it("refuses an extra advance of another partner or an unknown one", async () => {
    mockGet.mockImplementation(async (_u, id) =>
      id === "adv-1" ? advance() : id === "adv-2" ? advance({ id: "adv-2", clientId: "c2", clientName: "Other" }) : null
    );
    expect(await performCreateFinalInvoice("u1", "adv-1", ["adv-2"])).toEqual({ ok: false, reason: "partnerMismatch" });
    expect(await performCreateFinalInvoice("u1", "adv-1", ["ghost"])).toEqual({ ok: false, reason: "not_found" });
  });

  it("reports a lost race (guard rejects inside the save) as already_deducted", async () => {
    mockGet.mockResolvedValue(advance());
    mockUpsert.mockRejectedValue(new AdvanceDeductionError("advanceAlreadyDeducted", "adv-1"));
    expect(await performCreateFinalInvoice("u1", "adv-1")).toEqual({
      ok: false,
      reason: "already_deducted",
      advanceInvoiceIds: ["adv-1"],
    });
  });
});

describe("listOpenAdvanceOffers", () => {
  beforeEach(() => jest.resetAllMocks());

  it("returns each open advance with its prebuilt, linked deduction lines", async () => {
    mockOpen.mockResolvedValue([advance()]);
    const offers = await listOpenAdvanceOffers("u1", { clientId: "c1", clientName: "Acme Kft.", currency: "HUF" }, "fin-1");
    expect(mockOpen).toHaveBeenCalledWith("u1", { clientId: "c1", clientName: "Acme Kft.", currency: "HUF" }, "fin-1");
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ id: "adv-1", invoiceNumber: "ELO-2026-00001", gross: 127000, currency: "HUF" });
    expect(offers[0].deductionLines[0].advanceDeduction?.advanceInvoiceId).toBe("adv-1");
  });
});
