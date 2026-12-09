// lib/receipts/storno.test.ts
// Receipt cancellation (nyugta sztornó): a new, strictly numbered receipt with
// negated lines that references the original and flags it cancelled.
jest.mock("@/db", () => ({
  db: { select: jest.fn(), insert: jest.fn(), update: jest.fn() },
}));

jest.mock("drizzle-orm", () => ({
  ...jest.requireActual("drizzle-orm"),
  eq: jest.fn((_col: unknown, value: unknown) => ({ op: "eq", value })),
  inArray: jest.fn((_col: unknown, values: unknown[]) => ({ op: "inArray", values })),
  and: jest.fn((...conditions: unknown[]) => ({ op: "and", conditions })),
}));

jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));

// The sztornó takes its number from the same strict document_sequence as every
// receipt, inside one transaction with the inserts (here: the mocked db).
jest.mock("@/db/transaction", () => ({
  runInTransaction: jest.fn((fn: (tx: unknown) => unknown) => fn(jest.requireMock("@/db").db)),
}));
const mockAllocate = jest.fn();
jest.mock("@/lib/receipts/numbers", () => ({
  ...jest.requireActual("@/lib/receipts/numbers"),
  allocateReceiptNumber: (...args: unknown[]) => mockAllocate(...args),
}));

let mockIdCounter = 0;
jest.mock("@/lib/id", () => ({
  createId: jest.fn(() => `id-${++mockIdCounter}`),
  createSecureToken: jest.fn(() => "secure-qr-token"),
}));

jest.mock("@/lib/receipts/qr-payload", () => ({
  buildReceiptQrUrl: (token: string) => `http://localhost:8081/receipts/view?token=${token}`,
}));

import { db } from "@/db";
import { stornoReceipt } from "@/lib/receipts/service";

const mockDb = db as unknown as { select: jest.Mock; insert: jest.Mock; update: jest.Mock };

function selectChain(rows: unknown[]) {
  return {
    from: jest.fn(() => ({
      where: jest.fn(() => ({
        orderBy: jest.fn().mockResolvedValue(rows),
        then: (resolve: (value: unknown[]) => void) => resolve(rows),
      })),
    })),
  };
}

const now = new Date("2026-12-03T10:00:00.000Z");
const year = new Date().getFullYear();

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    userId: "u1",
    receiptNumber: `NYG-${year}-001`,
    clientName: "Walk-in",
    totalAmount: "1270",
    currency: "HUF",
    paymentMethod: "cash",
    language: "hu",
    qrToken: "tok-1",
    navSubmitted: false,
    stornoOfReceiptId: null,
    cancelledAt: null,
    cancelledByReceiptId: null,
    issuedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const lineRow = {
  id: "li1",
  receiptId: "r1",
  description: "Coffee",
  quantity: "2.0000",
  unitPrice: "500.00",
  vatRate: 27,
  unit: "db",
  sortOrder: 0,
};

/** Queues the selects stornoReceipt performs: the original and its lines. */
function queueSelects(original: unknown | null) {
  mockDb.select.mockReset();
  mockDb.select.mockReturnValueOnce(selectChain(original ? [original] : []));
  if (original) mockDb.select.mockReturnValueOnce(selectChain([lineRow]));
}

let insertValues: jest.Mock;
let updateSet: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockIdCounter = 0;
  mockAllocate.mockResolvedValue(`NYG-${year}-003`);
  insertValues = jest.fn((vals: unknown) => ({
    returning: jest.fn().mockResolvedValue(Array.isArray(vals) ? vals : [vals]),
  }));
  mockDb.insert.mockReturnValue({ values: insertValues });
  updateSet = jest.fn(() => ({ where: jest.fn().mockResolvedValue(undefined) }));
  mockDb.update.mockReturnValue({ set: updateSet });
});

describe("stornoReceipt", () => {
  it("creates a numbered sztornó receipt that references the original", async () => {
    queueSelects(row());

    const result = await stornoReceipt("u1", "r1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Next number in the same series — the original is never renumbered.
    expect(result.receipt.receiptNumber).toBe(`NYG-${year}-003`);
    expect(result.receipt.stornoOfReceiptId).toBe("r1");
    expect(result.receipt.totalAmount).toBe(-1270);
    const header = (insertValues.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(header.stornoOfReceiptId).toBe("r1");
    expect(header.totalAmount).toBe("-1270");
    expect(header.userId).toBe("u1");
    expect(header.currency).toBe("HUF");
  });

  it("takes its number from the strict receipt sequence, inside the transaction", async () => {
    queueSelects(row());
    mockAllocate.mockResolvedValueOnce(`NYG-${year}-008`);
    const result = await stornoReceipt("u1", "r1");
    expect(result.ok && result.receipt.receiptNumber).toBe(`NYG-${year}-008`);
    expect(mockAllocate).toHaveBeenCalledTimes(1);
    expect(mockAllocate.mock.calls[0][0]).toBe("u1");
    expect(mockAllocate.mock.calls[0][2]).toBe(mockDb);
  });

  it("copies the lines negated so the sztornó nets the original to zero", async () => {
    queueSelects(row());
    await stornoReceipt("u1", "r1");
    const lines = (insertValues.mock.calls[1] as unknown as [Record<string, unknown>[]])[0];
    expect(lines).toHaveLength(1);
    expect(lines[0].description).toBe("Coffee");
    expect(Number(lines[0].quantity)).toBe(-2);
    expect(Number(lines[0].unitPrice)).toBe(500);
    expect(Number(lines[0].quantity) * Number(lines[0].unitPrice) * 1.27).toBeCloseTo(-1270, 2);
  });

  it("flags the original as cancelled and links it to the sztornó", async () => {
    queueSelects(row());
    const result = await stornoReceipt("u1", "r1");
    expect(updateSet).toHaveBeenCalledTimes(1);
    const set = (updateSet.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(set.cancelledAt).toBeInstanceOf(Date);
    expect(set.cancelledByReceiptId).toBe(result.ok ? result.receipt.id : "missing");
    // Never deleted.
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });

  it("refuses to cancel a receipt twice (already_cancelled)", async () => {
    queueSelects(row({ cancelledAt: now, cancelledByReceiptId: "r2" }));
    const result = await stornoReceipt("u1", "r1");
    expect(result).toEqual({ ok: false, reason: "already_cancelled" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("refuses to cancel a sztornó receipt itself (is_storno)", async () => {
    queueSelects(row({ stornoOfReceiptId: "r0" }));
    const result = await stornoReceipt("u1", "r1");
    expect(result).toEqual({ ok: false, reason: "is_storno" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("reports not_found for another account's receipt and writes nothing", async () => {
    queueSelects(null);
    const result = await stornoReceipt("someone-else", "r1");
    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("maps a unique-index violation (concurrent double cancel) to already_cancelled", async () => {
    queueSelects(row());
    mockDb.insert.mockReturnValueOnce({
      values: jest.fn(() => ({
        returning: jest.fn().mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" })),
      })),
    });
    const result = await stornoReceipt("u1", "r1");
    expect(result).toEqual({ ok: false, reason: "already_cancelled" });
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
