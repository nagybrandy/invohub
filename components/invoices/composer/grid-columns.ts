// components/invoices/composer/grid-columns.ts
// The single source of truth for the line-item row's column widths (used by
// both the header line in StepLineItems and the cells in LineItemRow, so they
// cannot drift) and for which layout a MEASURED container gets
// (tokens.md §6.18):
//   - "row": container >= 820px — one row per item under one header line;
//     Megnevezés grows, Menny. 72, Egység 84, Egységár 112, ÁFA 112,
//     Összesen 128, delete 34.
//   - "stacked": narrower — Megnevezés full width (delete icon beside it),
//     then Menny., Egység, Egységár, ÁFA (and Összesen) on one labelled line.
// className strings are literal so NativeWind's content scan can find them.

export type LineItemLayout = "row" | "stacked";

export type ComposerGridColumn = {
  key: "index" | "description" | "quantity" | "unit" | "unitPrice" | "vat" | "net" | "gross" | "total" | "actions";
  /** i18n key for the header label ("" for the delete column). */
  labelKey: string;
  /** Column width in px (the description column has none: it grows). */
  width?: number;
  /** Static classes of the column in the one-row layout. */
  className: string;
};

export const COMPOSER_GRID_COLUMNS: ComposerGridColumn[] = [
  { key: "description", labelKey: "invoices.lineItemEditor.description", className: "min-w-[200px] flex-1" },
  { key: "quantity", labelKey: "invoices.lineItemEditor.quantity", width: 72, className: "w-[72px]" },
  { key: "unit", labelKey: "invoices.lineItemEditor.unitShort", width: 84, className: "w-[84px]" },
  { key: "unitPrice", labelKey: "invoices.lineItemEditor.unitPrice", width: 112, className: "w-[112px]" },
  { key: "vat", labelKey: "invoices.fields.vat", width: 112, className: "w-[112px]" },
  { key: "total", labelKey: "invoices.lineItemEditor.amountColumn", width: 128, className: "w-[128px] items-end" },
  { key: "actions", labelKey: "", width: 34, className: "w-[34px] items-center" },
];

/**
 * The dense table view's columns (spec 2026-12-05 §2.5): `#` 28, Megnevezés
 * (min 160), Menny. 64, Egység 68, Egységár 108, ÁFA 76, Nettó 108, Bruttó 116,
 * delete 32. Nettó and Bruttó are read-only.
 */
export const DENSE_GRID_COLUMNS: ComposerGridColumn[] = [
  { key: "index", labelKey: "composer.table.lineNumber", width: 28, className: "w-[28px]" },
  { key: "description", labelKey: "invoices.lineItemEditor.description", className: "min-w-[160px] flex-1" },
  { key: "quantity", labelKey: "invoices.lineItemEditor.quantity", width: 64, className: "w-[64px]" },
  { key: "unit", labelKey: "invoices.lineItemEditor.unitShort", width: 68, className: "w-[68px]" },
  { key: "unitPrice", labelKey: "invoices.lineItemEditor.unitPrice", width: 108, className: "w-[108px]" },
  { key: "vat", labelKey: "invoices.fields.vat", width: 76, className: "w-[76px]" },
  { key: "net", labelKey: "composer.table.net", width: 108, className: "w-[108px] items-end" },
  { key: "gross", labelKey: "composer.table.gross", width: 116, className: "w-[116px] items-end" },
  { key: "actions", labelKey: "", width: 32, className: "w-[32px] items-center" },
];

/**
 * Medium dense set (container 680–823px, e.g. the table view beside the open
 * 420px preview): no separate Nettó column — the Bruttó cell carries the
 * "nettó …" sub-line, so no amount is lost.
 */
export const DENSE_GRID_COLUMNS_MEDIUM: ComposerGridColumn[] = [
  { key: "index", labelKey: "composer.table.lineNumber", width: 24, className: "w-[24px]" },
  { key: "description", labelKey: "invoices.lineItemEditor.description", className: "min-w-[164px] flex-1" },
  { key: "quantity", labelKey: "invoices.lineItemEditor.quantity", width: 56, className: "w-[56px]" },
  { key: "unit", labelKey: "invoices.lineItemEditor.unitShort", width: 64, className: "w-[64px]" },
  { key: "unitPrice", labelKey: "invoices.lineItemEditor.unitPrice", width: 100, className: "w-[100px]" },
  { key: "vat", labelKey: "invoices.fields.vat", width: 72, className: "w-[72px]" },
  { key: "gross", labelKey: "composer.table.gross", width: 112, className: "w-[112px] items-end" },
  { key: "actions", labelKey: "", width: 32, className: "w-[32px] items-center" },
];

/** AAM users: no ÁFA, Nettó or Bruttó — one Összesen column (presentation only). */
export const DENSE_GRID_COLUMNS_AAM: ComposerGridColumn[] = [
  ...DENSE_GRID_COLUMNS.filter((c) => ["index", "description", "quantity", "unit", "unitPrice"].includes(c.key)),
  { key: "total", labelKey: "composer.table.total", width: 116, className: "w-[116px] items-end" },
  DENSE_GRID_COLUMNS[DENSE_GRID_COLUMNS.length - 1],
];

export function denseColumns(aam: boolean): ComposerGridColumn[] {
  return aam ? DENSE_GRID_COLUMNS_AAM : DENSE_GRID_COLUMNS;
}

/** Gap between the cells of a row, in px (gap-2). */
export const GRID_COLUMN_GAP = 8;

/** Container width from which each item is a single row (the design's 820px). */
export const ROW_LAYOUT_MIN_WIDTH = 820;

/** Fixed columns + the gaps between all columns + the description minimum: the narrowest container a set fits. */
export function rowMinWidth(columns: ComposerGridColumn[]): number {
  const fixed = columns.reduce((sum, col) => sum + (col.width ?? 0), 0);
  const descriptionMin = Number(/min-w-\[(\d+)px\]/.exec(columns.find((c) => c.key === "description")?.className ?? "")?.[1] ?? 0);
  return fixed + GRID_COLUMN_GAP * (columns.length - 1) + descriptionMin;
}

/** Dense table: 824 for the full set (re-derived from DENSE_GRID_COLUMNS). */
export const DENSE_ROW_LAYOUT_MIN_WIDTH = rowMinWidth(DENSE_GRID_COLUMNS);

/**
 * The dense column set a measured container gets: full from 824, medium from
 * 680, otherwise null (stacked card). AAM has its own set, which fits from 624.
 */
export function denseColumnsForWidth(width: number | null, aam: boolean): ComposerGridColumn[] | null {
  if (!width || width <= 0) return null;
  if (aam) return width >= rowMinWidth(DENSE_GRID_COLUMNS_AAM) ? DENSE_GRID_COLUMNS_AAM : null;
  if (width >= rowMinWidth(DENSE_GRID_COLUMNS)) return DENSE_GRID_COLUMNS;
  if (width >= rowMinWidth(DENSE_GRID_COLUMNS_MEDIUM)) return DENSE_GRID_COLUMNS_MEDIUM;
  return null;
}

/** Below this container width the line total moves to its own line and the cells shrink. */
export const COMPACT_MAX_WIDTH = 560;

/** Row layout when the measured container fits it; stacked otherwise (and while unmeasured: it cannot overflow). */
export function lineItemLayoutForWidth(width: number | null, dense = false, aam = false): LineItemLayout {
  if (!width || width <= 0) return "stacked";
  if (dense) return denseColumnsForWidth(width, aam) ? "row" : "stacked";
  return width >= ROW_LAYOUT_MIN_WIDTH ? "row" : "stacked";
}

/** True for a narrow container: cells shrink and Összesen gets its own line. Unmeasured counts as narrow. */
export function isCompactWidth(width: number | null): boolean {
  if (!width || width <= 0) return true;
  return width < COMPACT_MAX_WIDTH;
}

/** Sum of the fixed columns plus the gaps between all seven — what the description column has to share. */
export function fixedColumnsWidth(): number {
  const fixed = COMPOSER_GRID_COLUMNS.reduce((sum, col) => sum + (col.width ?? 0), 0);
  return fixed + GRID_COLUMN_GAP * (COMPOSER_GRID_COLUMNS.length - 1);
}
