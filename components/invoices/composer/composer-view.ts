// components/invoices/composer/composer-view.ts
// Pure presentation helpers of the single-page composer (redesign 2026-11):
// nothing here touches the composer's state, validation or API payloads.
import { isComposerView, type ComposerView } from "@/lib/companies/billing-settings";
import type { Invoice } from "@/lib/invoices/types";
import { LAYOUT } from "@/lib/theme/layout";

/** The paper is designed as a 560px-wide box (lib/invoices/paper/tokens.ts). */
export const PAPER_DESIGN_WIDTH = 560;
/** Largest zoom of the PDF view's paper on a wide stage. */
export const PAPER_MAX_SCALE = 1.3;
/** The "Kiállításhoz még kell" rail sits beside the paper from this window width. */
export const RAIL_MIN_WIDTH = 1100;

/** Scale that fits the paper into a window of `windowWidth` (24px gutter), capped at 130%. */
export function paperScaleForWidth(windowWidth: number): number {
  return Math.min(PAPER_MAX_SCALE, (windowWidth - 24) / PAPER_DESIGN_WIDTH);
}

export type EditorPresentation = "popover" | "sheet";

/** Phones (<= 700px) edit a region in a bottom sheet, wider windows in a popover. */
export function editorPresentation(windowWidth: number): EditorPresentation {
  return windowWidth <= LAYOUT.phoneMax ? "sheet" : "popover";
}

export type PopoverPosition = { placement: "below" | "above"; left: number; top: number };

const POPOVER_GAP = 6;

/**
 * Where the region editor popover goes, in the container's coordinates: under
 * the clicked region, flipped above it when it would run off the bottom of the
 * window (and there is room above). Anchor and container are window rects.
 */
export function popoverPosition(args: {
  anchor: { x: number; y: number; width: number; height: number };
  container: { x: number; y: number; width: number };
  windowHeight: number;
  popover: { width: number; height: number };
}): PopoverPosition {
  const { anchor, container, windowHeight, popover } = args;
  const left = Math.max(0, Math.min(anchor.x - container.x, container.width - popover.width));
  const belowBottom = anchor.y + anchor.height + POPOVER_GAP + popover.height;
  const roomAbove = anchor.y - POPOVER_GAP - popover.height >= 0;
  if (belowBottom > windowHeight && roomAbove) {
    return { placement: "above", left, top: anchor.y - container.y - popover.height - POPOVER_GAP };
  }
  return { placement: "below", left, top: anchor.y + anchor.height - container.y + POPOVER_GAP };
}

/** The stored view of a user; anything unknown (or not stored yet) is the PDF view. */
export function resolveComposerView(stored: unknown): ComposerView {
  return isComposerView(stored) ? stored : "pdf";
}

/** The page uses the side preview column from this window width (SPEC §3, wide). */
export const PREVIEW_SIDE_MIN_WIDTH = 1100;
/** Width of the side preview column in px (tokens.md §6.18). */
export const PREVIEW_COLUMN_WIDTH = 420;
/** Line items switch from the two-line card to one row at this container width. */
export const ITEM_ROW_MIN_WIDTH = 820;
/** Below this container width the line total drops to its own line. */
export const ITEM_TOTAL_OWN_LINE_MAX = 480;
/** The copy-from-invoice popover lists this many recent invoices. */
export const RECENT_INVOICE_COUNT = 5;
/** "Gyors hozzáadás" offers this many of the user's products. */
export const QUICK_PRODUCT_COUNT = 5;

export type PreviewPresentation = "side" | "sheet";

/** Side column from 1100px, a sheet below that. */
export function previewPresentation(windowWidth: number): PreviewPresentation {
  return windowWidth >= PREVIEW_SIDE_MIN_WIDTH ? "side" : "sheet";
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); null when either is not a date. */
export function daysBetween(from: string, to: string): number | null {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export type HotspotRect = { x: number; y: number; w: number; h: number };
export type HitSlop = { top: number; right: number; bottom: number; left: number };

/**
 * How far a region's touch target reaches beyond its rect (all in screen px)
 * so that it is at least `minPx` wide and tall. Where a neighbouring target
 * is in the way (it overlaps on the other axis) the free gap is split between
 * the two instead of overlapping it (unless `yieldToNeighbours` is off, for
 * touch, where a finger needs the full size and the larger target wins). Pure; `others` are the page's other rects.
 */
export function hotspotHitSlop(
  rect: HotspotRect,
  others: readonly HotspotRect[],
  minPx = 44,
  { yieldToNeighbours = true }: { yieldToNeighbours?: boolean } = {}
): HitSlop {
  const need = (size: number) => Math.max(0, (minPx - size) / 2);
  const slop: HitSlop = { top: need(rect.h), bottom: need(rect.h), left: need(rect.w), right: need(rect.w) };
  const eps = 0.01;
  // Touch: every target gets the full size; where two overlap, the later one wins the tap.
  if (!yieldToNeighbours) return slop;
  for (const o of others) {
    if (o === rect) continue;
    const overlapsX = o.x < rect.x + rect.w - eps && rect.x < o.x + o.w - eps;
    const overlapsY = o.y < rect.y + rect.h - eps && rect.y < o.y + o.h - eps;
    if (overlapsX) {
      const below = o.y - (rect.y + rect.h);
      const above = rect.y - (o.y + o.h);
      if (below >= -eps) slop.bottom = Math.min(slop.bottom, Math.max(0, below) / 2);
      if (above >= -eps) slop.top = Math.min(slop.top, Math.max(0, above) / 2);
    }
    if (overlapsY) {
      const right = o.x - (rect.x + rect.w);
      const left = rect.x - (o.x + o.w);
      if (right >= -eps) slop.right = Math.min(slop.right, Math.max(0, right) / 2);
      if (left >= -eps) slop.left = Math.min(slop.left, Math.max(0, left) / 2);
    }
  }
  return slop;
}

/** Last day of the month before `today` (YYYY-MM-DD in, YYYY-MM-DD out): the "Előző hó vége" chip. */
export function previousMonthEndIso(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)); // 1-12
  // Day 0 of this month is the last day of the previous one.
  const end = new Date(Date.UTC(year, month - 1, 0));
  return end.toISOString().slice(0, 10);
}

export type HighlightParts = { before: string; match: string; after: string };

/** Splits `text` around the first case-insensitive occurrence of `query` (for the bold match in the partner popover). */
export function highlightParts(text: string, query: string): HighlightParts {
  const q = query.trim();
  if (!q) return { before: text, match: "", after: "" };
  const index = text.toLowerCase().indexOf(q.toLowerCase());
  if (index < 0) return { before: text, match: "", after: "" };
  return {
    before: text.slice(0, index),
    match: text.slice(index, index + q.length),
    after: text.slice(index + q.length),
  };
}

/**
 * The invoices offered by "Másolás korábbi számlából": the most recent ones,
 * skipping storno documents (a copy of a reversal is never what anyone wants).
 * The API list is already newest-first; this keeps that order.
 */
export function recentInvoicesForCopy(invoices: Invoice[] | undefined, count = RECENT_INVOICE_COUNT): Invoice[] {
  return (invoices ?? []).filter((invoice) => invoice.documentType !== "storno").slice(0, count);
}

/** The select value of a line's VAT treatment: "normal:27" for a taxed rate, the category code otherwise. */
export function vatSelectValue(category: string, rate: number): string {
  return category === "normal" ? `normal:${rate}` : category;
}

/** Inverse of vatSelectValue. */
export function parseVatSelectValue(value: string): { category: string; rate: number | null } {
  if (value.startsWith("normal:")) return { category: "normal", rate: Number(value.slice(7)) };
  return { category: value, rate: null };
}

/**
 * Touch: which rect a tap at `point` (screen px, page coordinates) means.
 * Overlapping per-region slops would let the later one win and leave the
 * reachable area small, so the paper resolves the tap itself: the rect the
 * point is inside (the smaller one when several), else the nearest one within
 * `maxPx`. -1 when none is close. Pure.
 */
type TapCoordinates = {
  locationX?: number;
  locationY?: number;
  clientX?: number;
  clientY?: number;
  offsetX?: number;
  offsetY?: number;
};

/**
 * Where a press landed, in the tap layer's own px. Native gives
 * locationX/Y; react-native-web click events don't, so on web it is the
 * viewport point minus the layer's bounding box (offsetX/Y as a last resort).
 */
export function tapPointInLayer(event: {
  nativeEvent?: TapCoordinates;
  currentTarget?: unknown;
}): { x: number; y: number } | null {
  const n = event.nativeEvent ?? {};
  const finite = (a?: number, b?: number): a is number => Number.isFinite(a) && Number.isFinite(b);
  if (finite(n.locationX, n.locationY)) return { x: n.locationX, y: n.locationY as number };
  const box = (event.currentTarget as { getBoundingClientRect?: () => { left: number; top: number } } | undefined)
    ?.getBoundingClientRect?.();
  if (box && finite(n.clientX, n.clientY)) return { x: n.clientX - box.left, y: (n.clientY as number) - box.top };
  if (finite(n.offsetX, n.offsetY)) return { x: n.offsetX, y: n.offsetY as number };
  return null;
}

export function nearestHotspotIndex(point: { x: number; y: number }, rects: readonly HotspotRect[], maxPx = 22): number {
  let best = -1;
  let bestDistance = Infinity;
  let bestArea = Infinity;
  rects.forEach((r, index) => {
    const dx = Math.max(r.x - point.x, 0, point.x - (r.x + r.w));
    const dy = Math.max(r.y - point.y, 0, point.y - (r.y + r.h));
    const distance = Math.hypot(dx, dy);
    if (distance > maxPx) return;
    const area = r.w * r.h;
    if (distance < bestDistance - 1e-9 || (Math.abs(distance - bestDistance) <= 1e-9 && area < bestArea)) {
      best = index;
      bestDistance = distance;
      bestArea = area;
    }
  });
  return best;
}
