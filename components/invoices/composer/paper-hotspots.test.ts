import { buildHotspots } from "@/components/invoices/composer/paper-hotspots";
import type { Region } from "@/lib/invoices/paper/display-list";

const R = (id: string, page: number, x: number, y: number, w = 100, h = 20): Region => ({ id, page, x, y, w, h });

describe("buildHotspots", () => {
  const regions = [
    R("buyer", 0, 10, 100),
    R("itemsTable", 0, 10, 200),
    R("totals", 0, 10, 300),
    R("line:a", 0, 10, 220),
    R("seller", 0, 10, 20),
    R("seller", 0, 10, 60),
    R("currency", 0, 200, 150, 80, 30),
    R("notes", 0, 10, 700),
    R("notes", 1, 10, 20),
  ];
  const ids = new Set(["buyer", "line:a", "line:b", "seller", "currency", "exchangeRate", "notes", "docType"]);

  it("scales rects from points to px and skips the table header and totals", () => {
    const spots = buildHotspots({ regions, k: 2, ids });
    const buyer = spots.find((s) => s.id === "buyer")!;
    expect(buyer.rect).toEqual({ x: 20, y: 200, w: 200, h: 40 });
    expect(spots.some((s) => s.id === "itemsTable" || s.id === "totals")).toBe(false);
  });

  it("gives every rect of one id its own testID and page", () => {
    const spots = buildHotspots({ regions, k: 1, ids });
    expect(spots.filter((s) => s.id === "seller").map((s) => s.testID)).toEqual(["composer-region-seller", "composer-region-seller-2"]);
    expect(spots.filter((s) => s.id === "notes").map((s) => s.page)).toEqual([0, 1]);
  });

  it("anchors a line the paper has no row for at the items table header", () => {
    const b = buildHotspots({ regions, k: 1, ids }).find((s) => s.id === "line:b")!;
    expect(b.rect).toEqual({ x: 10, y: 200, w: 100, h: 20 });
  });

  it("anchors the missing Árfolyam cell on the right half of Pénznem", () => {
    const spots = buildHotspots({ regions, k: 1, ids });
    expect(spots.find((s) => s.id === "currency")!.rect).toEqual({ x: 200, y: 150, w: 40, h: 30 });
    expect(spots.find((s) => s.id === "exchangeRate")!.rect).toEqual({ x: 240, y: 150, w: 40, h: 30 });
  });

  it("leaves Pénznem whole when the paper prints the Árfolyam cell itself", () => {
    const spots = buildHotspots({ regions: [...regions, R("exchangeRate", 0, 300, 150, 50, 30)], k: 1, ids });
    expect(spots.find((s) => s.id === "currency")!.rect.w).toBe(80);
    expect(spots.filter((s) => s.id === "exchangeRate")).toHaveLength(1);
  });

  it("ignores regions the composer does not know", () => {
    expect(buildHotspots({ regions: [R("paymentReference", 0, 0, 0)], k: 1, ids })).toEqual([]);
  });
});
