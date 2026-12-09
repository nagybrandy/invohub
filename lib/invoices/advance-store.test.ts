// lib/invoices/advance-store.test.ts
// The DB layer is mocked (@/db) — the SQL narrows by user and ids; the
// "what counts as a live deduction / an open advance" rules are applied in JS
// and are what these tests pin down.
let mockRows: unknown[][] = [];

jest.mock("@/db", () => {
  const where = jest.fn(() => Promise.resolve(mockRows.shift() ?? []));
  const from = jest.fn(() => ({ where, innerJoin: jest.fn(() => ({ where })) }));
  return { db: { select: jest.fn(() => ({ from })) } };
});

import { db } from "@/db";
import { findDeductedAdvanceIds, listOpenAdvances } from "@/lib/invoices/advance-store";

const now = new Date("2026-03-01T00:00:00.000Z");

function invoiceRow(over: Record<string, unknown> = {}) {
  return {
    id: "adv-1",
    userId: "u1",
    companyId: null,
    clientId: "c1",
    invoiceNumber: "ELO-2026-00001",
    documentType: "advance",
    clientName: "Acme Kft.",
    clientTaxNumber: null,
    issueDate: "2026-03-01",
    dueDate: "2026-03-09",
    status: "paid",
    currency: "HUF",
    exchangeRate: null,
    notes: null,
    paymentMethod: null,
    paidAt: null,
    paidAmount: null,
    originalInvoiceId: null,
    modifiesInvoiceId: null,
    modificationIndex: null,
    convertedFromInvoiceId: null,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

function lineRow(invoiceId: string) {
  return {
    id: `l-${invoiceId}`,
    invoiceId,
    description: "Előleg",
    quantity: "1",
    unitPrice: "100000",
    vatRate: 27,
    vatCategory: "normal",
    vatExemptionReason: null,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
}

beforeEach(() => {
  mockRows = [];
  (db.select as jest.Mock).mockClear();
});

describe("findDeductedAdvanceIds", () => {
  it("does not query without ids", async () => {
    expect((await findDeductedAdvanceIds("u1", [], "fin-1")).size).toBe(0);
    expect(db.select).not.toHaveBeenCalled();
  });

  it("counts a live final invoice (draft or issued) but not a cancelled one, a storno, or the invoice itself", async () => {
    mockRows = [
      [
        { advanceInvoiceId: "a-live", invoiceId: "f-live", documentType: "invoice", status: "unpaid" },
        { advanceInvoiceId: "a-draft", invoiceId: "f-draft", documentType: "invoice", status: "draft" },
        // final invoice stornoed -> the advance may be deducted again
        { advanceInvoiceId: "a-cancelled", invoiceId: "f-c", documentType: "invoice", status: "cancelled" },
        // the storno document mirrors the deduction line but never "deducts"
        { advanceInvoiceId: "a-cancelled", invoiceId: "f-storno", documentType: "storno", status: "sent" },
        { advanceInvoiceId: "a-self", invoiceId: "fin-1", documentType: "invoice", status: "draft" },
      ],
    ];
    const result = await findDeductedAdvanceIds("u1", ["a-live", "a-draft", "a-cancelled", "a-self"], "fin-1");
    expect(Array.from(result).sort()).toEqual(["a-draft", "a-live"]);
  });
});

describe("listOpenAdvances", () => {
  const target = { clientId: "c1", clientName: "Acme Kft.", currency: "HUF" };

  it("returns issued advances of the partner/currency that no live final invoice deducts", async () => {
    mockRows = [
      [invoiceRow(), invoiceRow({ id: "adv-2", invoiceNumber: "ELO-2026-00002" }), invoiceRow({ id: "adv-3", clientId: "c9", clientName: "Other" })],
      [lineRow("adv-1"), lineRow("adv-2"), lineRow("adv-3")],
      [{ advanceInvoiceId: "adv-2", invoiceId: "f1", documentType: "invoice", status: "sent" }],
    ];
    const open = await listOpenAdvances("u1", target);
    expect(open.map((a) => a.id)).toEqual(["adv-1"]);
    expect(open[0].lineItems).toHaveLength(1);
  });

  it("returns an empty list without further queries when the partner has no advances", async () => {
    mockRows = [[]];
    expect(await listOpenAdvances("u1", target)).toEqual([]);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it("skips drafts and cancelled advances", async () => {
    mockRows = [
      [invoiceRow({ status: "draft", invoiceNumber: "" }), invoiceRow({ id: "adv-2", status: "cancelled" })],
      [],
    ];
    expect(await listOpenAdvances("u1", target)).toEqual([]);
  });
});
