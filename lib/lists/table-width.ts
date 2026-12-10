// lib/lists/table-width.ts
// When a list table has room for its columns (ListTable, the Főoldal "recent
// invoices" box). Below LAYOUT.listCardsMax the cards are used anyway; above
// it the table is used only if the fixed columns plus a readable minimum for
// each flexible column (e.g. Partner) fit. Otherwise a flexible column was
// squeezed to ~50 px and its text drew over the next column (owner feedback
// 2026-12-10, Főoldal with the docked assistant).
import { LAYOUT } from "@/lib/theme/layout";

/** Minimum width of a flexible (width-less) column, e.g. the partner name. */
export const FLEX_COLUMN_MIN_WIDTH = 160;
/** The trailing "..." menu cell. */
export const LIST_MENU_COLUMN_WIDTH = 44;
/** The row's own horizontal padding (px-2 on both sides). */
export const LIST_ROW_PADDING_X = 16;

/** Számlák / Főoldal invoice table: every column but Partner has a fixed width. */
export const INVOICE_LIST_COLUMN_WIDTHS = {
  serial: 156,
  issued: 112,
  due: 132,
  status: 124,
  nav: 56,
  gross: 148,
} as const;

export function listTableMinWidth(columns: { width?: number; minWidth?: number }[], hasMenu: boolean): number {
  const cols = columns.reduce((sum, c) => sum + (c.width ?? c.minWidth ?? FLEX_COLUMN_MIN_WIDTH), 0);
  return cols + LIST_ROW_PADDING_X + (hasMenu ? LIST_MENU_COLUMN_WIDTH : 0);
}

export function invoiceListMinTableWidth(hasMenu: boolean): number {
  const fixed = Object.values(INVOICE_LIST_COLUMN_WIDTHS).map((width) => ({ width }));
  return listTableMinWidth([...fixed, {}], hasMenu);
}

/** Cards when the container is phone/tablet-narrow or the table's columns do not fit. */
export function shouldUseListCards(containerWidth: number, minTableWidth: number): boolean {
  return containerWidth <= LAYOUT.listCardsMax || containerWidth < minTableWidth;
}
