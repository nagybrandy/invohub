// lib/receipts/service.test.ts
jest.mock("@/db", () => ({
  db: {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
  },
}));

// Condition builders return inspectable descriptors so the mocked `where`
// can filter rows the way Postgres would (see the listReceipts tests).
jest.mock("drizzle-orm", () => ({
  ...jest.requireActual("drizzle-orm"),
  eq: jest.fn((_col: unknown, value: unknown) => ({ op: "eq", value })),
  inArray: jest.fn((_col: unknown, values: unknown[]) => ({ op: "inArray", values })),
  and: jest.fn((...conditions: unknown[]) => ({ op: "and", conditions })),
}));

jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: jest.fn(),
}));

jest.mock("@/lib/id", () => ({
  createId: jest.fn(() => "receipt-id-1"),
  createSecureToken: jest.fn(() => "secure-qr-token"),
}));

jest.mock("@/lib/receipts/qr-payload", () => ({
  buildReceiptQrUrl: (token: string) =>
    `http://localhost:8081/receipts/view?token=${token}`,
}));

const mockTx = { insert: jest.fn(), select: jest.fn() };
jest.mock("@/db/transaction", () => ({
  runInTransaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(mockTx)),
}));
jest.mock("@/lib/receipts/numbers", () => ({
  allocateReceiptNumber: jest.fn().mockResolvedValue("NYG-2026-007"),
}));
jest.mock("@/lib/billing/enforce", () => ({
  assertCanIssueDocument: jest.fn().mockResolvedValue(undefined),
}));

import { track } from "@/lib/analytics/track";
import { db } from "@/db";
import { runInTransaction } from "@/db/transaction";
import { assertCanIssueDocument } from "@/lib/billing/enforce";
import { allocateReceiptNumber } from "@/lib/receipts/numbers";
import { getCompanyByUserId } from "@/lib/companies/service";
import {
  calculateLineItemTotals,
  createReceipt,
  getDailyVatAggregation,
  getPublicReceiptByToken,
  getVatAggregationForRange,
  listReceipts,
  markReceiptsSubmittedForRange,
  validateReceiptInput,
} from "@/lib/receipts/service";

const mockDb = db as unknown as {
  select: jest.Mock;
  insert: jest.Mock;
  update: jest.Mock;
};
const mockCompany = getCompanyByUserId as jest.MockedFunction<
  typeof getCompanyByUserId
>;

function makeWhereResult(rows: unknown[]) {
  return {
    orderBy: jest.fn().mockResolvedValue(rows),
    then: (resolve: (value: unknown[]) => void) => resolve(rows),
  };
}

function selectChain(rows: unknown[]) {
  return {
    from: jest.fn(() => ({
      where: jest.fn(() => makeWhereResult(rows)),
    })),
  };
}

describe("validateReceiptInput", () => {
  it("accepts a TAM line only at 0%", () => {
    const line = { description: "Magánóra", quantity: 1, unitPrice: 8000 };
    expect(validateReceiptInput({ lineItems: [{ ...line, vatRate: 0, vatCategory: "TAM" }] })).toBeNull();
    expect(validateReceiptInput({ lineItems: [{ ...line, vatRate: 27, vatCategory: "TAM" }] })).toContain("TAM");
    expect(validateReceiptInput({ lineItems: [{ ...line, vatRate: 0, vatCategory: "KBAET" as never }] })).toContain("vatCategory");
  });

  it("rejects a simple-mode vatRate that is not a Hungarian rate", () => {
    expect(validateReceiptInput({ totalAmount: 1000, vatRate: 20 })).toContain("vatRate");
  });

  it("accepts a simple-mode vatRate of 27/18/5/0", () => {
    for (const vatRate of [27, 18, 5, 0]) {
      expect(validateReceiptInput({ totalAmount: 1000, vatRate })).toBeNull();
    }
  });

  it("rejects when no totalAmount and no lineItems", () => {
    expect(validateReceiptInput({})).toContain("totalAmount or lineItems");
  });

  it("rejects non-positive totals without line items", () => {
    expect(validateReceiptInput({ totalAmount: 0 })).toContain(
      "greater than zero"
    );
  });

  it("accepts valid totalAmount input", () => {
    expect(
      validateReceiptInput({ totalAmount: 100, currency: "HUF" })
    ).toBeNull();
  });

  it("accepts valid lineItems input", () => {
    expect(
      validateReceiptInput({
        lineItems: [
          { description: "Item", quantity: 1, unitPrice: 1000, vatRate: 27 },
        ],
      })
    ).toBeNull();
  });

  it("rejects line item with empty description", () => {
    expect(
      validateReceiptInput({
        lineItems: [
          { description: "", quantity: 1, unitPrice: 1000, vatRate: 27 },
        ],
      })
    ).toContain("description");
  });

  it("rejects line item with zero quantity", () => {
    expect(
      validateReceiptInput({
        lineItems: [
          { description: "Item", quantity: 0, unitPrice: 1000, vatRate: 27 },
        ],
      })
    ).toContain("quantity");
  });

  // Nyugtaadat-szolgáltatás: a foreign-currency receipt needs its own daily
  // report with the applied exchange rate, which InvoHub does not record —
  // so receipts are HUF only (owner decision 2026-12-10).
  it("accepts HUF and refuses any other currency", () => {
    expect(validateReceiptInput({ totalAmount: 10, currency: "HUF" })).toBeNull();
    for (const currency of ["EUR", "USD", "GBP", "CHF"]) {
      expect(validateReceiptInput({ totalAmount: 10, currency })).toContain("HUF");
    }
  });

  it("rejects invalid currency", () => {
    expect(
      validateReceiptInput({
        totalAmount: 100,
        currency: "euro",
      })
    ).toContain("currency");
  });
});

describe("calculateLineItemTotals", () => {
  it("calculates single item with 27% VAT", () => {
    const result = calculateLineItemTotals([
      { description: "Item", quantity: 2, unitPrice: 1000, vatRate: 27 },
    ]);
    expect(result.netTotal).toBe(2000);
    expect(result.vatTotal).toBe(540);
    expect(result.grossTotal).toBe(2540);
    expect(result.vatBreakdown).toHaveLength(1);
    expect(result.vatBreakdown[0].vatRate).toBe(27);
  });

  it("aggregates multiple VAT rates", () => {
    const result = calculateLineItemTotals([
      { description: "A", quantity: 1, unitPrice: 1000, vatRate: 27 },
      { description: "B", quantity: 1, unitPrice: 500, vatRate: 5 },
      { description: "C", quantity: 1, unitPrice: 200, vatRate: 27 },
    ]);
    expect(result.vatBreakdown).toHaveLength(2);

    const vat27 = result.vatBreakdown.find((v) => v.vatRate === 27)!;
    expect(vat27.netAmount).toBe(1200);
    expect(vat27.vatAmount).toBe(324);
    expect(vat27.itemCount).toBe(2);

    const vat5 = result.vatBreakdown.find((v) => v.vatRate === 5)!;
    expect(vat5.netAmount).toBe(500);
    expect(vat5.vatAmount).toBe(25);
    expect(vat5.itemCount).toBe(1);
  });

  it("handles zero VAT rate", () => {
    const result = calculateLineItemTotals([
      { description: "Tax-free", quantity: 1, unitPrice: 1000, vatRate: 0 },
    ]);
    expect(result.netTotal).toBe(1000);
    expect(result.vatTotal).toBe(0);
    expect(result.grossTotal).toBe(1000);
  });
});

describe("getPublicReceiptByToken", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany.mockResolvedValue({
      id: "c1",
      userId: "u1",
      name: "Demo Kft.",
      createdAt: "",
      updatedAt: "",
    });
  });

  it("returns null for empty token", async () => {
    expect(await getPublicReceiptByToken("")).toBeNull();
  });

  it("maps public receipt view", async () => {
    mockDb.select.mockReturnValue(
      selectChain([
        {
          id: "r1",
          userId: "u1",
          receiptNumber: "NYG-2026-001",
          clientName: "Walk-in",
          totalAmount: "12500",
          currency: "HUF",
          qrToken: "qr-token",
          paymentMethod: "cash",
          navSubmitted: false,
          issuedAt: new Date("2026-07-04T10:00:00.000Z"),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ])
    );

    const view = await getPublicReceiptByToken("qr-token");
    expect(view?.receiptNumber).toBe("NYG-2026-001");
    expect(view?.issuerName).toBe("Demo Kft.");
    expect(view?.verified).toBe(true);
  });

  // Áfa tv. 173. § (1) c) / (3): a nyugta must show the issuer's adószám,
  // name and address — the public QR page is the customer's copy.
  it("includes the issuer's tax number and address", async () => {
    mockCompany.mockResolvedValue({
      id: "c1",
      userId: "u1",
      name: "Demo Kft.",
      taxNumber: "12345678-1-42",
      zipCode: "1051",
      city: "Budapest",
      address: "Fő utca 1.",
      createdAt: "",
      updatedAt: "",
    });
    mockDb.select.mockReturnValue(
      selectChain([
        {
          id: "r1",
          userId: "u1",
          receiptNumber: "NYG-2026-001",
          clientName: null,
          totalAmount: "12500",
          currency: "HUF",
          qrToken: "qr-token",
          paymentMethod: "cash",
          navSubmitted: false,
          issuedAt: new Date("2026-07-04T10:00:00.000Z"),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ])
    );

    const view = await getPublicReceiptByToken("qr-token");
    expect(view?.issuerTaxNumber).toBe("12345678-1-42");
    expect(view?.issuerAddress).toBe("1051 Budapest, Fő utca 1.");
  });
});

describe("createReceipt", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTx.insert.mockImplementation((...a: unknown[]) => mockDb.insert(...a));
    mockDb.select.mockReturnValue(selectChain([]));
    mockDb.insert.mockReturnValue({
      values: jest.fn(() => ({
        returning: jest.fn().mockResolvedValue([
          {
            id: "receipt-id-1",
            userId: "u1",
            receiptNumber: "NYG-2026-001",
            clientName: "Walk-in",
            totalAmount: "5000",
            currency: "HUF",
            paymentMethod: "cash",
            navSubmitted: false,
            qrToken: "receipt-id-1",
            issuedAt: new Date("2026-07-04T10:00:00.000Z"),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    });
  });

  describe("plan limit", () => {
    const ENV_FLAG = process.env.BILLING_ENFORCEMENT_ENABLED;
    afterEach(() => {
      if (ENV_FLAG === undefined) delete process.env.BILLING_ENFORCEMENT_ENABLED;
      else process.env.BILLING_ENFORCEMENT_ENABLED = ENV_FLAG;
    });

    it("with enforcement off: still asks (a no-op), inside the numbering transaction", async () => {
      await createReceipt("u1", { totalAmount: 5000 });
      expect(assertCanIssueDocument).toHaveBeenCalledWith("u1", "receipt", expect.objectContaining({ tx: mockTx }));
      expect(runInTransaction).toHaveBeenCalledTimes(1);
    });

    it("records receipt_issued after the write, with no amount", async () => {
      const r = await createReceipt("u1", { totalAmount: 5000 });
      expect(track).toHaveBeenCalledWith("receipt_issued", { userId: "u1", entityId: r.id });
    });

    it("with enforcement on: checks and inserts inside ONE transaction, on the tx handle", async () => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      await createReceipt("u1", { totalAmount: 5000 });
      expect(runInTransaction).toHaveBeenCalledTimes(1);
      expect(assertCanIssueDocument).toHaveBeenCalledWith("u1", "receipt", expect.objectContaining({ tx: mockTx }));
      expect(mockTx.insert).toHaveBeenCalled();
    });

    it("inserts nothing when the limit refuses it", async () => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      (assertCanIssueDocument as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("limit"), { code: "planLimitReached", status: 402 }));
      await expect(createReceipt("u1", { totalAmount: 5000 })).rejects.toMatchObject({ code: "planLimitReached" });
      expect(mockTx.insert).not.toHaveBeenCalled();
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it("a receipt storno passes the storno type and its original, so it is never blocked or counted", async () => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      await createReceipt("u1", { totalAmount: 5000 }, { documentType: "storno", referencedDocumentId: "rcpt-0" });
      expect(assertCanIssueDocument).toHaveBeenCalledWith("u1", "storno", expect.objectContaining({ tx: mockTx, referencedDocumentId: "rcpt-0" }));
    });
  });

  // A total-only receipt with a VAT rate is stored as one line, so the NAV
  // daily report (gross per tax rate) can place it; the gross stays exactly
  // what the user typed.
  it("stores a simple-mode receipt with a vatRate as one line, keeping the typed gross", async () => {
    const values = jest.fn((v: unknown) => ({
      returning: jest.fn().mockResolvedValue(
        Array.isArray(v)
          ? v.map((li) => ({ ...li, createdAt: new Date(), updatedAt: new Date() }))
          : [{ id: "receipt-id-1", userId: "u1", receiptNumber: "NYG-2026-001", totalAmount: "5000", currency: "HUF", paymentMethod: "cash", navSubmitted: false, qrToken: "t", issuedAt: new Date(), createdAt: new Date(), updatedAt: new Date() }]
      ),
    }));
    mockDb.insert.mockReturnValue({ values });
    await createReceipt("u1", { totalAmount: 5000, vatRate: 27 });
    const receiptRow = (values.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(receiptRow.totalAmount).toBe("5000");
    const lines = (values.mock.calls[1] as unknown as [Record<string, unknown>[]])[0];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: "1", unitPrice: "3937.01", vatRate: 27 });
  });

  it("allocates the number inside the same transaction that inserts the receipt", async () => {
    const values = jest.fn(() => ({ returning: jest.fn().mockResolvedValue([{ id: "receipt-id-1", userId: "u1", receiptNumber: "NYG-2026-007", totalAmount: "5000", currency: "HUF", paymentMethod: "cash", navSubmitted: false, qrToken: "t", issuedAt: new Date(), createdAt: new Date(), updatedAt: new Date() }]) }));
    mockDb.insert.mockReturnValue({ values });
    await createReceipt("u1", { totalAmount: 5000 });
    expect(runInTransaction).toHaveBeenCalledTimes(1);
    expect(allocateReceiptNumber).toHaveBeenCalledWith("u1", expect.any(Date), mockTx);
    expect(mockTx.insert).toHaveBeenCalled();
    expect((values.mock.calls[0] as unknown as [Record<string, unknown>])[0].receiptNumber).toBe("NYG-2026-007");
  });

  it("does not allocate a sequence number when the caller supplies one", async () => {
    const values = jest.fn(() => ({ returning: jest.fn().mockResolvedValue([{ id: "receipt-id-1", userId: "u1", receiptNumber: "SAJAT-1", totalAmount: "5000", currency: "HUF", paymentMethod: "cash", navSubmitted: false, qrToken: "t", issuedAt: new Date(), createdAt: new Date(), updatedAt: new Date() }]) }));
    mockDb.insert.mockReturnValue({ values });
    await createReceipt("u1", { totalAmount: 5000, receiptNumber: "SAJAT-1" });
    expect(allocateReceiptNumber).not.toHaveBeenCalled();
    expect((values.mock.calls[0] as unknown as [Record<string, unknown>])[0].receiptNumber).toBe("SAJAT-1");
  });

  it("creates receipt with generated number", async () => {
    const record = await createReceipt("u1", { totalAmount: 5000 });
    expect(record.receiptNumber).toMatch(/^NYG-/);
    expect(record.qrUrl).toContain("/receipts/view?token=");
  });

  it("always stores Hungarian: a nyugta is Hungarian-only (Áfa tv. 178. § (4))", async () => {
    const values = jest.fn(() => ({ returning: jest.fn().mockResolvedValue([{ id: "receipt-id-1", userId: "u1", receiptNumber: "NYG-2026-001", totalAmount: "5000", currency: "HUF", paymentMethod: "cash", navSubmitted: false, qrToken: "t", language: "hu", issuedAt: new Date(), createdAt: new Date(), updatedAt: new Date() }]) }));
    mockDb.insert.mockReturnValue({ values });
    await createReceipt("u1", { totalAmount: 5000, language: "en" });
    expect((values.mock.calls[0] as unknown as [Record<string, unknown>])[0].language).toBe("hu");
    await createReceipt("u1", { totalAmount: 5000, language: "de" });
    expect((values.mock.calls[1] as unknown as [Record<string, unknown>])[0].language).toBe("hu");
    await createReceipt("u1", { totalAmount: 5000 });
    expect((values.mock.calls[2] as unknown as [Record<string, unknown>])[0].language).toBe("hu");
  });

  it("creates receipt with line items and calculates total", async () => {
    const record = await createReceipt("u1", {
      lineItems: [
        { description: "Kávé", quantity: 2, unitPrice: 500, vatRate: 27 },
      ],
    });
    expect(record.receiptNumber).toMatch(/^NYG-/);
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });
});

const rangeReceiptRow = {
  id: "r1",
  userId: "u1",
  receiptNumber: "NYG-2026-001",
  clientName: "Walk-in",
  totalAmount: "1270",
  currency: "HUF",
  paymentMethod: "cash",
  qrToken: "qr-token",
  navSubmitted: false,
  issuedAt: new Date("2026-07-05T10:00:00.000Z"),
  createdAt: new Date("2026-07-05T10:00:00.000Z"),
  updatedAt: new Date("2026-07-05T10:00:00.000Z"),
};

const rangeLineItemRow = {
  id: "li-1",
  receiptId: "r1",
  description: "Kávé",
  quantity: "1",
  unitPrice: "1000",
  vatRate: 27,
  unit: "db",
  sortOrder: 0,
};

describe("getVatAggregationForRange", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("aggregates receipts within the given instant range under the given reportDate", async () => {
    mockDb.select
      .mockReturnValueOnce(selectChain([rangeReceiptRow]))
      .mockReturnValueOnce(selectChain([rangeLineItemRow]));

    const result = await getVatAggregationForRange(
      "u1",
      new Date("2026-07-04T22:00:00.000Z"),
      new Date("2026-07-05T21:59:59.999Z"),
      "2026-07-05"
    );

    expect(result.reportDate).toBe("2026-07-05");
    expect(result.receiptCount).toBe(1);
    expect(result.startReceiptNumber).toBe("NYG-2026-001");
    expect(result.endReceiptNumber).toBe("NYG-2026-001");
    expect(result.vatBreakdown).toHaveLength(1);
  });
});

describe("getDailyVatAggregation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("still returns the same shape, delegating to getVatAggregationForRange with the local calendar day", async () => {
    mockDb.select
      .mockReturnValueOnce(selectChain([rangeReceiptRow]))
      .mockReturnValueOnce(selectChain([rangeLineItemRow]));

    const inputDate = new Date("2026-07-05T10:00:00.000Z");
    const result = await getDailyVatAggregation("u1", inputDate);

    // reportDate is derived the same (unchanged, environment-local-day)
    // way the pre-existing implementation derived it — delegation must
    // not change this behaviour, so we compute it identically here
    // rather than hardcoding a date string that would couple this test
    // to the test runner's own timezone.
    const localDayStart = new Date(inputDate);
    localDayStart.setHours(0, 0, 0, 0);
    expect(result.reportDate).toBe(localDayStart.toISOString().slice(0, 10));
    expect(result.receiptCount).toBe(1);
    expect(result.startReceiptNumber).toBe("NYG-2026-001");
    expect(result.endReceiptNumber).toBe("NYG-2026-001");
    expect(result.vatBreakdown).toHaveLength(1);
  });
});

describe("markReceiptsSubmittedForRange", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("issues a single update scoped to the user and the given range", async () => {
    const whereMock = jest.fn().mockResolvedValue(undefined);
    const setMock = jest.fn(() => ({ where: whereMock }));
    mockDb.update.mockReturnValue({ set: setMock });

    await markReceiptsSubmittedForRange(
      "u1",
      new Date("2026-07-04T22:00:00.000Z"),
      new Date("2026-07-05T21:59:59.999Z")
    );

    expect(mockDb.update).toHaveBeenCalledTimes(1);
    expect(setMock).toHaveBeenCalledWith(
      expect.objectContaining({ navSubmitted: true })
    );
    expect(whereMock).toHaveBeenCalledTimes(1);
  });
});

describe("listReceipts", () => {
  type Condition = { op: string; value?: unknown; values?: unknown[] };

  function matchesReceiptId(receiptId: string, cond: Condition): boolean {
    if (cond.op === "eq") return cond.value === receiptId;
    if (cond.op === "inArray") return cond.values!.includes(receiptId);
    throw new Error(`Unexpected condition ${cond.op}`);
  }

  function receiptRow(id: string, receiptNumber: string) {
    return {
      id,
      userId: "u1",
      receiptNumber,
      clientName: null,
      totalAmount: "1000",
      currency: "HUF",
      paymentMethod: "cash",
      navSubmitted: false,
      qrToken: `qr-${id}`,
      issuedAt: new Date("2026-07-04T10:00:00.000Z"),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  function lineItemRow(id: string, receiptId: string, sortOrder: number) {
    return {
      id,
      receiptId,
      description: `Item ${id}`,
      quantity: "1",
      unitPrice: "1000",
      vatRate: 27,
      unit: "db",
      sortOrder,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads and groups line items for every receipt, not just the first", async () => {
    const receipts = [
      receiptRow("r1", "NYG-2026-003"),
      receiptRow("r2", "NYG-2026-002"),
      receiptRow("r3", "NYG-2026-001"),
    ];
    const lineItems = [
      lineItemRow("li1", "r1", 0),
      lineItemRow("li2", "r2", 0),
      lineItemRow("li3", "r2", 1),
      lineItemRow("li4", "r3", 0),
      lineItemRow("other", "someone-elses-receipt", 0),
    ];

    mockDb.select.mockReturnValueOnce(selectChain(receipts)).mockReturnValueOnce({
      from: jest.fn(() => ({
        where: jest.fn((cond: Condition) =>
          Promise.resolve(lineItems.filter((li) => matchesReceiptId(li.receiptId, cond))),
        ),
      })),
    });

    const result = await listReceipts("u1");

    expect(result.map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(result[0].lineItems.map((li) => li.id)).toEqual(["li1"]);
    expect(result[1].lineItems.map((li) => li.id)).toEqual(["li2", "li3"]);
    expect(result[2].lineItems.map((li) => li.id)).toEqual(["li4"]);
    expect(mockDb.select).toHaveBeenCalledTimes(2);
  });

  it("skips the line item query when the user has no receipts", async () => {
    mockDb.select.mockReturnValueOnce(selectChain([]));

    expect(await listReceipts("u1")).toEqual([]);
    expect(mockDb.select).toHaveBeenCalledTimes(1);
  });
});
