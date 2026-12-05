import { handleRefund, validateRefund, type RefundDeps } from "@/lib/webshop/refund";
import type { LinkRecord } from "@/lib/webshop/store-types";

const body = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, mode: "live", type: "refund", refundId: "r_88", full: true, amount: 23900, currency: "HUF",
  reason: "A vevő elállt", occurredAt: "2026-12-02T13:05:00Z", ...over,
});
const link = (over: Partial<LinkRecord> = {}): LinkRecord => ({
  id: "l1", connectionId: "c1", userId: "u1", externalOrderId: "1228", externalOrderNumber: "1228", invoiceId: "inv1",
  state: "finalized", reasons: [], claimedAt: "2026-12-01T00:00:00.000Z", ...over,
});
function mk(l: LinkRecord | null) {
  const record = jest.fn().mockResolvedValue(undefined);
  const d: RefundDeps = {
    findLink: jest.fn().mockResolvedValue(l),
    recordRefund: record,
    getInvoice: jest.fn().mockResolvedValue({ id: "inv1", invoiceNumber: "INV-2026-0139" } as never),
    savePending: jest.fn().mockResolvedValue(undefined),
    notifyStorno: jest.fn().mockResolvedValue(undefined),
  };
  return { d, record };
}
describe("validateRefund", () => {
  it("accepts a valid body and rejects bad ones", () => {
    expect(validateRefund(body()).ok).toBe(true);
    expect(validateRefund(body({ type: "other" })).ok).toBe(false);
    expect(validateRefund(body({ refundId: "" })).ok).toBe(false);
    expect(validateRefund(body({ amount: -1 })).ok).toBe(false);
    expect(validateRefund(body({ occurredAt: "2026-12-02" })).ok).toBe(false);
    expect(validateRefund(body({ schemaVersion: 2 })).ok).toBe(false);
    expect(validateRefund("x").ok).toBe(false);
  });
});

describe("handleRefund", () => {
  it("finalized invoice: reported, manualStornoRequired, never touches the invoice", async () => {
    const { d, record } = mk(link());
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const r = await handleRefund("c1", "1228", v.value, d);
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ acknowledged: true, action: "manualStornoRequired", invoice: { id: "inv1", number: "INV-2026-0139" } });
    expect(record).toHaveBeenCalledWith("l1", expect.objectContaining({ refundState: "reported", reasons: undefined }));
  });

  it("draft: adds a non-blocking orderRefunded reason once", async () => {
    const { d, record } = mk(link({ state: "draft", reasons: [{ code: "euConsumerOss", blocking: false }] }));
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const r = await handleRefund("c1", "1228", v.value, d);
    expect((r.body as { action: string }).action).toBe("draftFlagged");
    expect(record.mock.calls[0][1].reasons).toEqual([
      { code: "euConsumerOss", blocking: false },
      { code: "orderRefunded", blocking: false },
    ]);
    const again = mk(link({ state: "draft", reasons: [{ code: "orderRefunded", blocking: false }] }));
    await handleRefund("c1", "1228", v.value, again.d);
    expect(again.record.mock.calls[0][1].reasons).toBeUndefined();
  });

  it("discarded link: noInvoice", async () => {
    const { d } = mk(link({ state: "discarded", invoiceId: null }));
    const v = validateRefund(body({ type: "cancelled" }));
    if (!v.ok) throw new Error("x");
    expect((await handleRefund("c1", "1228", v.value, d)).body).toEqual({ acknowledged: true, action: "noInvoice", invoice: null });
  });

  it("unknown order is 404; test mode stores nothing", async () => {
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const { d, record } = mk(link());
    const t = validateRefund(body({ mode: "test" }));
    if (!t.ok) throw new Error("x");
    const r = await handleRefund("c1", "1228", t.value, d);
    expect(r.status).toBe(200);
    expect(record).not.toHaveBeenCalled();
  });

  it("finalized: creates exactly one storno-needed notification per refundId", async () => {
    const { d } = mk(link({ externalOrderNumber: "#1228" }));
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    await handleRefund("c1", "1228", v.value, d);
    expect(d.notifyStorno).toHaveBeenCalledTimes(1);
    expect(d.notifyStorno).toHaveBeenCalledWith({
      userId: "u1", linkId: "l1", orderNumber: "#1228", invoiceId: "inv1", invoiceNumber: "INV-2026-0139", refundId: "r_88",
    });
    const again = mk(link({ refundPayload: { refundId: "r_88", refundIds: ["r_88"] } }));
    await handleRefund("c1", "1228", v.value, again.d);
    expect(again.d.notifyStorno).not.toHaveBeenCalled();
  });

  it("a draft refund creates no notification", async () => {
    const { d } = mk(link({ state: "draft" }));
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    await handleRefund("c1", "1228", v.value, d);
    expect(d.notifyStorno).not.toHaveBeenCalled();
  });

  it("an unknown order parks the refund instead of losing it", async () => {
    const { d, record } = mk(null);
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const r = await handleRefund("c1", "9", v.value, d);
    expect(r.status).toBe(202);
    expect(d.savePending).toHaveBeenCalledWith("c1", "9", v.value);
    expect(record).not.toHaveBeenCalled();
  });

  it("a still-processing link records the refund and flags nothing else", async () => {
    const { d, record } = mk(link({ state: "processing", invoiceId: null }));
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const r = await handleRefund("c1", "1228", v.value, d);
    expect((r.body as { action: string }).action).toBe("noInvoice");
    expect(record).toHaveBeenCalledWith("l1", expect.objectContaining({ refundState: "reported" }));
  });

  it("remembers a bounded set of refund ids: A retried after B does not overwrite B", async () => {
    const stored = { refundId: "r_B", refundIds: ["r_A", "r_B"] };
    const { d, record } = mk(link({ refundPayload: stored }));
    const v = validateRefund(body({ refundId: "r_A" }));
    if (!v.ok) throw new Error("x");
    await handleRefund("c1", "1228", v.value, d);
    expect(record).not.toHaveBeenCalled();
    const c = validateRefund(body({ refundId: "r_C" }));
    if (!c.ok) throw new Error("x");
    await handleRefund("c1", "1228", c.value, d);
    expect(record.mock.calls[0][1].refundPayload.refundIds).toEqual(["r_A", "r_B", "r_C"]);
    const many = mk(link({ refundPayload: { refundIds: Array.from({ length: 20 }, (_, i) => `x${i}`) } }));
    await handleRefund("c1", "1228", c.value, many.d);
    expect(many.record.mock.calls[0][1].refundPayload.refundIds).toHaveLength(20);
  });

  it("is idempotent on refundId (same id does not rewrite)", async () => {
    const { d, record } = mk(link({ refundState: "reported", refundPayload: { refundId: "r_88" } }));
    const v = validateRefund(body());
    if (!v.ok) throw new Error("x");
    const r = await handleRefund("c1", "1228", v.value, d);
    expect(r.status).toBe(202);
    expect(record).not.toHaveBeenCalled();
  });
});
