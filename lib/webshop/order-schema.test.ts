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

  it("allows a negative fee line", () => {
    const o = baseOrder();
    const r = validateWebshopOrder({
      ...o,
      lines: [...o.lines, { type: "fee", name: "Kredit", quantity: 1, netTotal: -100, taxTotal: -27 }],
    });
    expect(r.ok).toBe(true);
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
