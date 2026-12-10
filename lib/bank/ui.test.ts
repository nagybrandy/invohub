import {
  allDuplicate,
  defaultApplied,
  importErrorKind,
  parseAmountInput,
  reasonKey,
  remainingAfter,
  splitTotals,
} from "@/lib/bank/ui";

describe("bank ui helpers", () => {
  it("applies min(transfer, outstanding) by default", () => {
    expect(defaultApplied("100.00", "250.00")).toBe("100.00");
    expect(defaultApplied("300.00", "250.00")).toBe("250.00");
    expect(defaultApplied("250.00", "250.00")).toBe("250.00");
  });

  it("computes the remaining balance after a partial payment", () => {
    expect(remainingAfter("250.00", "100.50")).toBe("149.50");
    expect(remainingAfter("250.00", "250.00")).toBe("0.00");
  });

  it("parses amount input with comma or dot and at most 2 decimals", () => {
    expect(parseAmountInput("1 234,5")).toBe("1234.50");
    expect(parseAmountInput("12.345")).toBeNull();
    expect(parseAmountInput("0")).toBeNull();
    expect(parseAmountInput("abc")).toBeNull();
  });

  it("totals a split and flags over-allocation", () => {
    expect(splitTotals("300.00", ["100.00", "150.00"])).toEqual({ allocated: "250.00", left: "50.00", over: false });
    expect(splitTotals("300.00", ["200.00", "150.00"]).over).toBe(true);
  });

  it("maps API error codes to an import error kind", () => {
    expect(importErrorKind("unknown_format")).toBe("unknownFormat");
    expect(importErrorKind("too_large")).toBe("tooLarge");
    expect(importErrorKind("planFeatureNotIncluded")).toBe("planFeature");
    expect(importErrorKind("unreadable_file")).toBe("unreadable");
    expect(importErrorKind("whatever")).toBe("generic");
  });

  it("detects an all-duplicate upload", () => {
    expect(allDuplicate({ total: 4, new: 0, duplicate: 4 })).toBe(true);
    expect(allDuplicate({ total: 4, new: 1, duplicate: 3 })).toBe(false);
    expect(allDuplicate({ total: 0, new: 0, duplicate: 0 })).toBe(false);
  });

  it("maps scorer reason codes to i18n keys", () => {
    expect(reasonKey("amount_equal")).toBe("bank.reason.amountEqual");
    expect(reasonKey("invoice_number_in_remittance")).toBe("bank.reason.invoiceNumber");
    expect(reasonKey("counterparty_exact")).toBe("bank.reason.nameExact");
    expect(reasonKey("something_new")).toBeNull();
  });
});
