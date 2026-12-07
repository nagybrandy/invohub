// components/invoices/composer/grid-columns.test.ts
import {
  COMPACT_MAX_WIDTH,
  COMPOSER_GRID_COLUMNS,
  DENSE_GRID_COLUMNS,
  DENSE_ROW_LAYOUT_MIN_WIDTH,
  DENSE_GRID_COLUMNS_AAM,
  DENSE_GRID_COLUMNS_MEDIUM,
  denseColumns,
  denseColumnsForWidth,
  rowMinWidth,
  ROW_LAYOUT_MIN_WIDTH,
  fixedColumnsWidth,
  isCompactWidth,
  lineItemLayoutForWidth,
} from "@/components/invoices/composer/grid-columns";

describe("line-item row columns (tokens.md §6.18)", () => {
  it("uses the design's widths: Menny. 72, Egység 84, Egységár 112, ÁFA 112, Összesen 128, delete 34", () => {
    const widths = Object.fromEntries(COMPOSER_GRID_COLUMNS.map((c) => [c.key, c.width]));
    expect(widths).toMatchObject({ quantity: 72, unit: 84, unitPrice: 112, vat: 112, total: 128, actions: 34 });
  });

  it("lets Megnevezés grow", () => {
    const description = COMPOSER_GRID_COLUMNS.find((c) => c.key === "description")!;
    expect(description.width).toBeUndefined();
    expect(description.className).toContain("flex-1");
  });

  it("keeps the class names in step with the widths", () => {
    for (const col of COMPOSER_GRID_COLUMNS) {
      if (col.width) expect(col.className).toContain(`w-[${col.width}px]`);
    }
  });

  it("leaves room for a usable Megnevezés at the 820px threshold", () => {
    expect(ROW_LAYOUT_MIN_WIDTH - fixedColumnsWidth()).toBeGreaterThanOrEqual(200);
  });
});

describe("lineItemLayoutForWidth", () => {
  it("is one row per item from 820px and stacked below", () => {
    expect(lineItemLayoutForWidth(820)).toBe("row");
    expect(lineItemLayoutForWidth(1100)).toBe("row");
    expect(lineItemLayoutForWidth(819)).toBe("stacked");
    expect(lineItemLayoutForWidth(343)).toBe("stacked");
  });

  it("falls back to the layout that cannot overflow while unmeasured", () => {
    expect(lineItemLayoutForWidth(null)).toBe("stacked");
    expect(lineItemLayoutForWidth(0)).toBe("stacked");
  });
});

describe("isCompactWidth", () => {
  it("moves Összesen to its own line on narrow containers", () => {
    expect(isCompactWidth(COMPACT_MAX_WIDTH - 1)).toBe(true);
    expect(isCompactWidth(COMPACT_MAX_WIDTH)).toBe(false);
    expect(isCompactWidth(null)).toBe(true);
  });
});

describe("dense table view columns (spec 2026-12-05 §2.5)", () => {
  it("uses the compact widths", () => {
    const widths = Object.fromEntries(DENSE_GRID_COLUMNS.map((c) => [c.key, c.width]));
    expect(widths).toMatchObject({
      index: 28, quantity: 64, unit: 68, unitPrice: 108, vat: 76, net: 108, gross: 116, actions: 32,
    });
    expect(DENSE_GRID_COLUMNS.find((c) => c.key === "description")!.className).toContain("min-w-[160px]");
  });

  it("keeps class names in step with widths and fits the 820px threshold", () => {
    for (const col of DENSE_GRID_COLUMNS) {
      if (col.width) expect(col.className).toContain(`w-[${col.width}px]`);
    }
    const fixed = DENSE_GRID_COLUMNS.reduce((sum, c) => sum + (c.width ?? 0), 0) + 8 * (DENSE_GRID_COLUMNS.length - 1);
    expect(DENSE_ROW_LAYOUT_MIN_WIDTH - fixed).toBeGreaterThanOrEqual(160);
  });

  it("AAM drops ÁFA, Nettó and Bruttó for a single Összesen column", () => {
    const keys = denseColumns(true).map((c) => c.key);
    expect(keys).toEqual(["index", "description", "quantity", "unit", "unitPrice", "total", "actions"]);
    expect(denseColumns(false)).toBe(DENSE_GRID_COLUMNS);
  });
});

describe("medium dense set and denseColumnsForWidth (A6)", () => {
  it("rowMinWidth is 824 / 680 / 624", () => {
    expect(rowMinWidth(DENSE_GRID_COLUMNS)).toBe(824);
    expect(rowMinWidth(DENSE_GRID_COLUMNS_MEDIUM)).toBe(680);
    expect(rowMinWidth(DENSE_GRID_COLUMNS_AAM)).toBe(624);
    expect(DENSE_ROW_LAYOUT_MIN_WIDTH).toBe(824);
  });

  it("the medium set has no Nettó column and keeps class names in step with widths", () => {
    expect(DENSE_GRID_COLUMNS_MEDIUM.map((c) => c.key)).toEqual(["index", "description", "quantity", "unit", "unitPrice", "vat", "gross", "actions"]);
    for (const col of DENSE_GRID_COLUMNS_MEDIUM) if (col.width) expect(col.className).toContain(`w-[${col.width}px]`);
  });

  it("picks full from 824, medium from 680, stacked below", () => {
    expect(denseColumnsForWidth(824, false)).toBe(DENSE_GRID_COLUMNS);
    expect(denseColumnsForWidth(823, false)).toBe(DENSE_GRID_COLUMNS_MEDIUM);
    expect(denseColumnsForWidth(680, false)).toBe(DENSE_GRID_COLUMNS_MEDIUM);
    expect(denseColumnsForWidth(679, false)).toBeNull();
    expect(denseColumnsForWidth(null, false)).toBeNull();
  });

  it("AAM keeps its own set from 624", () => {
    expect(denseColumnsForWidth(624, true)).toBe(DENSE_GRID_COLUMNS_AAM);
    expect(denseColumnsForWidth(623, true)).toBeNull();
  });

  it("lineItemLayoutForWidth is a row whenever a dense set fits", () => {
    expect(lineItemLayoutForWidth(700, true)).toBe("row");
    expect(lineItemLayoutForWidth(679, true)).toBe("stacked");
    expect(lineItemLayoutForWidth(650, true, true)).toBe("row");
    expect(lineItemLayoutForWidth(700, false)).toBe("stacked");
  });
});
