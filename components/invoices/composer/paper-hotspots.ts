// components/invoices/composer/paper-hotspots.ts
// Turns the region rectangles the real renderer reported (PDF points) into the
// hotspots the composer lays over the canvas (screen px), plus the fallback
// anchors for composer regions the paper does not print a rect for:
//   line:<id>     -> the items table header (an empty line is still a row, but
//                    a list that has not caught up yet must not lose the button)
//   exchangeRate  -> the right half of the Pénznem cell (a foreign-currency
//                    invoice without a rate prints no Árfolyam cell)
// Regions with nowhere to anchor (empty notes) are chrome buttons handled by
// the view. Totals and the table header are not interactive.
import type { HotspotRect } from "@/components/invoices/composer/composer-view";
import type { Region } from "@/lib/invoices/paper/display-list";

export type Hotspot = {
  /** Composer region id (`buyer`, `line:abc`, …). */
  id: string;
  /** Unique per rect: `composer-region-<id>`, then `-2`, `-3` for further rects of one id. */
  testID: string;
  page: number;
  /** Screen px, in the page's coordinates. */
  rect: HotspotRect;
};

const NOT_INTERACTIVE = new Set(["itemsTable", "totals"]);

export function buildHotspots(args: { regions: readonly Region[]; k: number; ids: ReadonlySet<string> }): Hotspot[] {
  const { regions, k, ids } = args;
  const px = (r: Region): HotspotRect => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
  const spots: Hotspot[] = [];
  const count = new Map<string, number>();
  const add = (id: string, page: number, rect: HotspotRect) => {
    const n = (count.get(id) ?? 0) + 1;
    count.set(id, n);
    spots.push({ id, testID: n === 1 ? `composer-region-${id}` : `composer-region-${id}-${n}`, page, rect });
  };

  const printed = new Set(regions.map((r) => r.id));
  const halve = ids.has("exchangeRate") && !printed.has("exchangeRate");
  for (const region of regions) {
    if (NOT_INTERACTIVE.has(region.id) || !ids.has(region.id)) continue;
    const rect = px(region);
    if (halve && region.id === "currency") {
      add("currency", region.page, { ...rect, w: rect.w / 2 });
      add("exchangeRate", region.page, { ...rect, x: rect.x + rect.w / 2, w: rect.w / 2 });
    } else {
      add(region.id, region.page, rect);
    }
  }

  const header = regions.find((r) => r.id === "itemsTable");
  if (header) {
    for (const id of ids) {
      if (id.startsWith("line:") && !printed.has(id)) add(id, header.page, px(header));
    }
  }
  return spots;
}
