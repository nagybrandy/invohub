import { baseOrder } from "@/lib/webshop/fixtures";
import { validateWebshopOrder } from "@/lib/webshop/order-schema";

function errPaths(body: unknown): string[] {
  const r = validateWebshopOrder(body);
  return r.ok ? [] : r.errors.map((e) => e.path);
}

describe("validateWebshopOrder", () => {
  it("accepts a valid order and ignores unknown top-level keys", () => {
    const r = validateWebshopOrder({ ...baseOrder(), mystery: 1 });
    expect(r.ok).toBe(true);
  });

  it("rejects non-objects and wrong schemaVersion", () => {
    expect(validateWebshopOrder(null).ok).toBe(false);
    const r = validateWebshopOrder({ ...baseOrder(), schemaVersion: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.unsupportedSchemaVersion).toBe(true);
  });

  it("rejects bad mode, order id, dates without offset and unknown currency", () => {
    const o = baseOrder();
    expect(errPaths({ ...o, mode: "prod" })).toContain("mode");
    expect(errPaths({ ...o, order: { ...o.order, id: "a b" } })).toContain("order.id");
    expect(errPaths({ ...o, order: { ...o.order, id: "" } })).toContain("order.id");
    expect(errPaths({ ...o, order: { ...o.order, createdAt: "2026-12-05" } })).toContain("order.createdAt");
    expect(errPaths({ ...o, order: { ...o.order, paidAt: "2026-12-05" } })).toContain("order.paidAt");
    expect(errPaths({ ...o, order: { ...o.order, currency: "huf" } })).toContain("order.currency");
  });

  it("rejects empty or oversized lines and bad numbers", () => {
    const o = baseOrder();
    expect(errPaths({ ...o, lines: [] })).toContain("lines");
    expect(errPaths({ ...o, lines: Array(201).fill(o.lines[0]) })).toContain("lines");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], quantity: 0 }] })).toContain("lines[0].quantity");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], netTotal: Infinity }] })).toContain("lines[0].netTotal");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], netTotal: -5 }] })).toContain("lines[0].netTotal");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], type: "gift" }] })).toContain("lines[0].type");
  });

  it("allows negative fee lines only; rejects negative product/shipping lines, negative totals and out-of-range amounts", () => {
    const o = baseOrder();
    const fee = { type: "fee", name: "Kredit", quantity: 1, netTotal: -100, taxTotal: -27 };
    expect(errPaths({ ...o, lines: [...o.lines, fee] })).toEqual([]);
    expect(errPaths({ ...o, lines: [...o.lines, { ...fee, netTotal: -1e9 - 1 }] })).toContain("lines[1].netTotal");
    expect(errPaths({ ...o, lines: [...o.lines, { ...fee, type: "shipping" }] })).toEqual(
      expect.arrayContaining(["lines[1].netTotal", "lines[1].taxTotal"]),
    );
    expect(errPaths({ ...o, order: { ...o.order, totalTax: -1 } })).toContain("order.totalTax");
    expect(errPaths({ ...o, order: { ...o.order, total: 1e9 + 1 } })).toContain("order.total");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], netTotal: 1e9 + 1 }] })).toContain("lines[0].netTotal");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], quantity: 1e6 + 1 }] })).toContain("lines[0].quantity");
    expect(errPaths({ ...o, lines: [{ ...o.lines[0], quantity: 1e6, netTotal: 1e9, taxTotal: 0 }] })).toEqual([]);
  });

  it("caps coupon codes at 20 codes of 64 characters", () => {
    const o = baseOrder();
    const code = (n: number) => ({ code: "x".repeat(n) });
    expect(errPaths({ ...o, discounts: Array.from({ length: 21 }, () => code(5)) })).toContain("discounts");
    expect(errPaths({ ...o, discounts: [code(65)] })).toContain("discounts[0].code");
    expect(errPaths({ ...o, discounts: Array.from({ length: 20 }, () => code(64)) })).toEqual([]);
  });

  it("does not 400 on an incomplete billing address (that is a draft)", () => {
    const o = baseOrder();
    const r = validateWebshopOrder({ ...o, buyer: { ...o.buyer, billing: { country: "HU", zip: "", city: "" } } });
    expect(r.ok).toBe(true);
  });

  it("trims strings", () => {
    const o = baseOrder();
    const r = validateWebshopOrder({ ...o, buyer: { ...o.buyer, firstName: "  Márta " } });
    expect(r.ok && r.order.buyer.firstName).toBe("Márta");
  });
});
