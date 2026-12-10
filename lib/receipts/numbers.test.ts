// lib/receipts/numbers.test.ts
import {
  compareReceiptNumbers,
  allocateReceiptNumber,
  formatReceiptNumber,
  maxReceiptSeq,
  receiptNumberYear,
} from "@/lib/receipts/numbers";

describe("receiptNumberYear", () => {
  it("uses the Hungarian calendar year, not UTC: 2027-01-01 00:30 in Budapest is 2027", () => {
    // 2026-12-31T23:30Z = 2027-01-01 00:30 CET
    expect(receiptNumberYear(new Date("2026-12-31T23:30:00.000Z"))).toBe(2027);
  });

  it("still the old year one minute before Budapest midnight", () => {
    expect(receiptNumberYear(new Date("2026-12-31T22:59:00.000Z"))).toBe(2026);
  });
});

describe("formatReceiptNumber", () => {
  it("pads to three digits and grows past 999", () => {
    expect(formatReceiptNumber(2026, 7)).toBe("NYG-2026-007");
    expect(formatReceiptNumber(2026, 1234)).toBe("NYG-2026-1234");
  });
});

describe("maxReceiptSeq", () => {
  it("returns the highest counter of that year only", () => {
    expect(
      maxReceiptSeq(["NYG-2026-001", "NYG-2026-012", "NYG-2025-099", "SAJAT-1"], 2026)
    ).toBe(12);
  });

  it("is 0 when the year has none", () => {
    expect(maxReceiptSeq([], 2027)).toBe(0);
  });
});

describe("allocateReceiptNumber", () => {
  function fakeExecutor(existing: string[], returnedLastNumber: number) {
    const where = jest.fn().mockResolvedValue(existing.map((receiptNumber) => ({ receiptNumber })));
    const select = jest.fn(() => ({ from: jest.fn(() => ({ where })) }));
    const onConflictDoUpdate = jest.fn(() => ({
      returning: jest.fn().mockResolvedValue([{ lastNumber: returnedLastNumber }]),
    }));
    const values = jest.fn(() => ({ onConflictDoUpdate }));
    const insert = jest.fn(() => ({ values }));
    return { executor: { select, insert }, values, onConflictDoUpdate };
  }

  it("bumps the per-user receipt sequence for the Budapest year and formats its value", async () => {
    const { executor, values } = fakeExecutor([], 1);
    const num = await allocateReceiptNumber("u1", new Date("2026-12-31T23:30:00.000Z"), executor as never);
    expect(num).toBe("NYG-2027-001");
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", docType: "receipt", year: 2027, lastNumber: 1 })
    );
  });

  it("seeds the sequence above receipts issued before the sequence existed", async () => {
    const { executor, values, onConflictDoUpdate } = fakeExecutor(["NYG-2026-001", "NYG-2026-041"], 42);
    const num = await allocateReceiptNumber("u1", new Date("2026-06-01T10:00:00.000Z"), executor as never);
    expect(num).toBe("NYG-2026-042");
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, lastNumber: 42 }));
    expect(onConflictDoUpdate).toHaveBeenCalled();
  });

  it("throws when the upsert returns nothing", async () => {
    const { executor } = fakeExecutor([], 1);
    (executor.insert as jest.Mock).mockReturnValue({
      values: () => ({ onConflictDoUpdate: () => ({ returning: jest.fn().mockResolvedValue([]) }) }),
    });
    await expect(allocateReceiptNumber("u1", new Date(), executor as never)).rejects.toThrow();
  });
});

describe("compareReceiptNumbers", () => {
  it("orders the series numerically past 999 (NYG-YYYY-999 before NYG-YYYY-1000)", () => {
    const sorted = ["NYG-2026-1000", "NYG-2026-999", "NYG-2026-001"].sort(compareReceiptNumbers);
    expect(sorted).toEqual(["NYG-2026-001", "NYG-2026-999", "NYG-2026-1000"]);
  });
});
