import { buildOrderStatus, orderIdFromRequest } from "@/lib/webshop/order-status";
import type { LinkRecord } from "@/lib/webshop/store-types";

const link = (over: Partial<LinkRecord> = {}): LinkRecord => ({
  id: "l1", connectionId: "c1", userId: "u1", externalOrderId: "1241", externalOrderNumber: "1241", invoiceId: "inv1",
  state: "finalized", reasons: [], claimedAt: "", orderTotal: "12700", currency: "HUF", ...over,
});

describe("buildOrderStatus", () => {
  it("finalized: number and pdf path", () => {
    const s = buildOrderStatus(link(), { id: "inv1", invoiceNumber: "INV-1", status: "unpaid", currency: "HUF" } as never);
    expect(s.outcome).toBe("finalized");
    expect(s.invoice).toMatchObject({ number: "INV-1", pdfPath: "/api/v1/webshop/orders/1241/pdf", grossTotal: 12700 });
  });
  it("draft: no number, no pdf path", () => {
    const s = buildOrderStatus(link({ state: "draft" }), { id: "inv1", invoiceNumber: "", status: "draft", currency: "HUF" } as never);
    expect(s.outcome).toBe("draft");
    expect(s.invoice).toMatchObject({ number: null, pdfPath: null });
  });
  it("discarded: no invoice", () => {
    expect(buildOrderStatus(link({ state: "discarded" }), null).invoice).toBeNull();
  });
});

describe("orderIdFromRequest", () => {
  it("prefers router params, falls back to the path", async () => {
    expect(await orderIdFromRequest(new Request("http://x/api/v1/webshop/orders/9"), { id: "5" })).toBe("5");
    expect(await orderIdFromRequest(new Request("http://x/api/v1/webshop/orders/A%3A1/pdf"), undefined)).toBe("A:1");
  });
});
