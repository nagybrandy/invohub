// lib/lists/table-width.test.ts
import {
  FLEX_COLUMN_MIN_WIDTH,
  INVOICE_LIST_COLUMN_WIDTHS,
  LIST_MENU_COLUMN_WIDTH,
  LIST_ROW_PADDING_X,
  invoiceListMinTableWidth,
  listTableMinWidth,
  shouldUseListCards,
} from "@/lib/lists/table-width";

describe("listTableMinWidth", () => {
  it("adds the fixed columns, a minimum for each flexible column, the row padding and the menu", () => {
    expect(listTableMinWidth([{ width: 100 }, {}, { width: 50 }], true)).toBe(
      100 + FLEX_COLUMN_MIN_WIDTH + 50 + LIST_ROW_PADDING_X + LIST_MENU_COLUMN_WIDTH,
    );
    expect(listTableMinWidth([{ width: 100 }, { minWidth: 200 }], false)).toBe(100 + 200 + LIST_ROW_PADDING_X);
  });

  it("the invoice table needs room for the partner name next to the fixed columns", () => {
    const fixed = Object.values(INVOICE_LIST_COLUMN_WIDTHS).reduce((a, b) => a + b, 0);
    expect(invoiceListMinTableWidth(true)).toBe(fixed + FLEX_COLUMN_MIN_WIDTH + LIST_ROW_PADDING_X + LIST_MENU_COLUMN_WIDTH);
    expect(invoiceListMinTableWidth(false)).toBe(fixed + FLEX_COLUMN_MIN_WIDTH + LIST_ROW_PADDING_X);
  });
});

describe("shouldUseListCards", () => {
  it("uses cards at or below the 820 px breakpoint", () => {
    expect(shouldUseListCards(820, 500)).toBe(true);
    expect(shouldUseListCards(821, 500)).toBe(false);
  });

  it("uses cards when the columns would not fit (the partner name would overlap the date)", () => {
    // Owner screenshot 2026-12-10: an ~840 px recent-invoices box squeezed Partner to ~50 px.
    expect(shouldUseListCards(840, invoiceListMinTableWidth(true))).toBe(true);
    expect(shouldUseListCards(invoiceListMinTableWidth(true), invoiceListMinTableWidth(true))).toBe(false);
  });
});
