// components/invoices/composer/composer-view.test.ts
import { makeInvoice } from "@/__tests__/fixtures/invoices";
import {
  PAPER_MAX_SCALE,
  hotspotHitSlop,
  nearestHotspotIndex,
  tapPointInLayer,
  popoverPosition,
  daysBetween,
  editorPresentation,
  paperScaleForWidth,
  resolveComposerView,
  highlightParts,
  parseVatSelectValue,
  previewPresentation,
  previousMonthEndIso,
  recentInvoicesForCopy,
  vatSelectValue,
} from "@/components/invoices/composer/composer-view";

describe("previewPresentation", () => {
  it("opens the preview as a side column from 1100px and as a sheet below", () => {
    expect(previewPresentation(1440)).toBe("side");
    expect(previewPresentation(1100)).toBe("side");
    expect(previewPresentation(1099)).toBe("sheet");
    expect(previewPresentation(375)).toBe("sheet");
  });
});

describe("daysBetween", () => {
  it("counts whole days between two ISO dates", () => {
    expect(daysBetween("2026-11-03", "2026-11-11")).toBe(8);
    expect(daysBetween("2026-11-03", "2026-11-03")).toBe(0);
    expect(daysBetween("2026-11-11", "2026-11-03")).toBe(-8);
  });

  it("is not thrown off by a daylight-saving change", () => {
    expect(daysBetween("2026-03-25", "2026-04-02")).toBe(8);
  });

  it("returns null for something that is not a date", () => {
    expect(daysBetween("", "2026-11-03")).toBeNull();
    expect(daysBetween("2026-11-03", "nope")).toBeNull();
  });
});

describe("previousMonthEndIso", () => {
  it("returns the last day of the previous month", () => {
    expect(previousMonthEndIso("2026-11-03")).toBe("2026-10-31");
    expect(previousMonthEndIso("2026-03-15")).toBe("2026-02-28");
    expect(previousMonthEndIso("2028-03-01")).toBe("2028-02-29");
  });

  it("crosses the year boundary", () => {
    expect(previousMonthEndIso("2026-01-09")).toBe("2025-12-31");
  });
});

describe("highlightParts", () => {
  it("splits around the first case-insensitive match", () => {
    expect(highlightParts("Zöld Energia Zrt.", "zö")).toEqual({ before: "", match: "Zö", after: "ld Energia Zrt." });
    expect(highlightParts("Acme Zöld", "ZÖ")).toEqual({ before: "Acme ", match: "Zö", after: "ld" });
  });

  it("leaves the text whole when nothing matches or the query is empty", () => {
    expect(highlightParts("Acme", "zz")).toEqual({ before: "Acme", match: "", after: "" });
    expect(highlightParts("Acme", "  ")).toEqual({ before: "Acme", match: "", after: "" });
  });
});

describe("recentInvoicesForCopy", () => {
  it("keeps the first five, in order, and skips storno documents", () => {
    const list = [
      makeInvoice({ id: "1" }),
      makeInvoice({ id: "s", documentType: "storno" }),
      makeInvoice({ id: "2" }),
      makeInvoice({ id: "3" }),
      makeInvoice({ id: "4" }),
      makeInvoice({ id: "5" }),
      makeInvoice({ id: "6" }),
    ];
    expect(recentInvoicesForCopy(list).map((i) => i.id)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("copes with a list that has not loaded", () => {
    expect(recentInvoicesForCopy(undefined)).toEqual([]);
  });
});

describe("VAT select values", () => {
  it("round-trips a taxed rate and an exempt category", () => {
    expect(vatSelectValue("normal", 27)).toBe("normal:27");
    expect(parseVatSelectValue("normal:27")).toEqual({ category: "normal", rate: 27 });
    expect(vatSelectValue("AAM", 0)).toBe("AAM");
    expect(parseVatSelectValue("AAM")).toEqual({ category: "AAM", rate: null });
  });
});

describe("paperScaleForWidth", () => {
  it("fits the 560px paper to a phone minus 24px of gutter", () => {
    expect(paperScaleForWidth(375)).toBeCloseTo(0.627, 3);
  });
  it("is capped at 130% on wide stages", () => {
    expect(paperScaleForWidth(1440)).toBe(PAPER_MAX_SCALE);
  });
});

describe("editorPresentation", () => {
  it("chooses bottom sheets at 375px and popovers on desktop", () => {
    expect(editorPresentation(375)).toBe("sheet");
    expect(editorPresentation(700)).toBe("sheet");
    expect(editorPresentation(701)).toBe("popover");
    expect(editorPresentation(1440)).toBe("popover");
  });
});

describe("resolveComposerView", () => {
  it("defaults to the PDF view and honours a stored table choice", () => {
    expect(resolveComposerView(undefined)).toBe("pdf");
    expect(resolveComposerView(null)).toBe("pdf");
    expect(resolveComposerView("table")).toBe("table");
    expect(resolveComposerView("junk")).toBe("pdf");
  });
});

describe("popoverPosition", () => {
  const container = { x: 100, y: 50, width: 900 };
  const popover = { width: 440, height: 480 };

  it("opens below the clicked region, left-aligned with it", () => {
    const pos = popoverPosition({ anchor: { x: 300, y: 200, width: 150, height: 40 }, container, windowHeight: 1000, popover });
    expect(pos).toEqual({ placement: "below", left: 200, top: 200 + 40 - 50 + 6 });
  });

  it("flips above near the bottom edge of the window", () => {
    const pos = popoverPosition({ anchor: { x: 300, y: 800, width: 150, height: 40 }, container, windowHeight: 900, popover });
    expect(pos.placement).toBe("above");
    expect(pos.top).toBe(800 - 50 - 480 - 6);
  });

  it("stays below when there is no room above either", () => {
    const pos = popoverPosition({ anchor: { x: 300, y: 100, width: 150, height: 40 }, container, windowHeight: 400, popover });
    expect(pos.placement).toBe("below");
  });

  it("clamps horizontally inside the container", () => {
    const right = popoverPosition({ anchor: { x: 950, y: 100, width: 100, height: 40 }, container, windowHeight: 1000, popover });
    expect(right.left).toBe(900 - 440);
    const left = popoverPosition({ anchor: { x: 20, y: 100, width: 100, height: 40 }, container, windowHeight: 1000, popover });
    expect(left.left).toBe(0);
  });
});

describe("hotspotHitSlop", () => {
  it("lets a small target reach 44px on each axis, centred", () => {
    expect(hotspotHitSlop({ x: 100, y: 100, w: 100, h: 20 }, [])).toEqual({ top: 12, bottom: 12, left: 0, right: 0 });
    expect(hotspotHitSlop({ x: 100, y: 100, w: 10, h: 10 }, [])).toEqual({ top: 17, bottom: 17, left: 17, right: 17 });
  });

  it("does not grow a target that is already big enough", () => {
    expect(hotspotHitSlop({ x: 0, y: 0, w: 200, h: 60 }, [])).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it("splits the free gap with a neighbour below / above instead of overlapping it", () => {
    const a = { x: 0, y: 0, w: 100, h: 20 };
    const b = { x: 0, y: 30, w: 100, h: 20 }; // 10px below a
    expect(hotspotHitSlop(a, [a, b])).toEqual({ top: 12, bottom: 5, left: 0, right: 0 });
    expect(hotspotHitSlop(b, [a, b])).toEqual({ top: 5, bottom: 12, left: 0, right: 0 });
  });

  it("touching neighbours get no slop towards each other", () => {
    const a = { x: 0, y: 0, w: 100, h: 20 };
    const b = { x: 0, y: 20, w: 100, h: 20 };
    expect(hotspotHitSlop(a, [b]).bottom).toBe(0);
    expect(hotspotHitSlop(b, [a]).top).toBe(0);
  });

  it("splits horizontally between side-by-side cells, and ignores rects that are not in the way", () => {
    const a = { x: 0, y: 0, w: 30, h: 50 };
    const b = { x: 40, y: 0, w: 30, h: 50 };
    const far = { x: 0, y: 500, w: 30, h: 50 };
    const slop = hotspotHitSlop(a, [b, far]);
    expect(slop.right).toBe(5);
    expect(slop.left).toBe(7);
    expect(slop.top).toBe(0);
  });

  it("on touch (yieldToNeighbours off) the full 44px wins even against touching neighbours", () => {
    const a = { x: 0, y: 0, w: 100, h: 20 };
    const b = { x: 0, y: 20, w: 100, h: 20 };
    expect(hotspotHitSlop(a, [a, b], 44, { yieldToNeighbours: false })).toEqual({ top: 12, bottom: 12, left: 0, right: 0 });
    expect(hotspotHitSlop(b, [a, b], 44, { yieldToNeighbours: false })).toEqual({ top: 12, bottom: 12, left: 0, right: 0 });
  });
});

describe("nearestHotspotIndex (touch)", () => {
  // phone paper (k ~ 0.62): the doc type, the number under it, and three meta cells
  const docType = { x: 247, y: 21, w: 99, h: 16 };
  const number = { x: 247, y: 38, w: 99, h: 9 };
  const issue = { x: 21, y: 80, w: 62, h: 22 };
  const fulfil = { x: 83, y: 80, w: 62, h: 22 };
  const due = { x: 145, y: 80, w: 62, h: 22 };
  const all = [docType, number, issue, fulfil, due];

  it("a tap inside a rect is that rect", () => {
    expect(nearestHotspotIndex({ x: 300, y: 25 }, all)).toBe(0);
    expect(nearestHotspotIndex({ x: 300, y: 42 }, all)).toBe(1);
  });

  it("a tap in the gap goes to the closer one", () => {
    expect(nearestHotspotIndex({ x: 300, y: 37.2 }, all)).toBe(0);
    expect(nearestHotspotIndex({ x: 300, y: 37.9 }, all)).toBe(1);
  });

  it("a tap just below a thin rect (finger overshoot) still reaches it, up to 22px", () => {
    expect(nearestHotspotIndex({ x: 300, y: 47 + 20 }, all)).toBe(1);
    expect(nearestHotspotIndex({ x: 300, y: 47 + 23 }, all)).toBe(-1);
  });

  it("between side-by-side meta cells it picks the nearer cell, and far away it picks nothing", () => {
    expect(nearestHotspotIndex({ x: 80, y: 110 }, all)).toBe(2);
    expect(nearestHotspotIndex({ x: 86, y: 110 }, all)).toBe(3);
    expect(nearestHotspotIndex({ x: 10, y: 400 }, all)).toBe(-1);
  });

  it("overlapping rects: the smaller one wins inside both", () => {
    expect(nearestHotspotIndex({ x: 5, y: 5 }, [{ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 10, h: 10 }])).toBe(1);
  });
});

describe("tapPointInLayer (touch layer, native and web events)", () => {
  it("uses locationX/Y when the platform gives them (native)", () => {
    expect(tapPointInLayer({ nativeEvent: { locationX: 12, locationY: 34 } })).toEqual({ x: 12, y: 34 });
  });

  it("on web falls back to clientX/Y minus the layer's bounding box", () => {
    const currentTarget = { getBoundingClientRect: () => ({ left: 100, top: 200 }) };
    expect(tapPointInLayer({ nativeEvent: { clientX: 130, clientY: 245 }, currentTarget })).toEqual({ x: 30, y: 45 });
  });

  it("ignores NaN locations and uses offsetX/Y when there is no bounding box", () => {
    expect(tapPointInLayer({ nativeEvent: { locationX: Number.NaN, locationY: Number.NaN, offsetX: 7, offsetY: 9 } })).toEqual({ x: 7, y: 9 });
  });

  it("returns null when the event carries no usable coordinates", () => {
    expect(tapPointInLayer({ nativeEvent: {} })).toBeNull();
    expect(tapPointInLayer({})).toBeNull();
  });
});
