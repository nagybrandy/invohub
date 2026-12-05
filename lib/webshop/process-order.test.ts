import { baseOrder } from "@/lib/webshop/fixtures";
import { processWebshopOrder, type ProcessDeps } from "@/lib/webshop/process-order";
import type { LinkRecord, WebshopStore } from "@/lib/webshop/store-types";

const NOW = new Date("2026-12-05T12:00:00Z");
const CONNECTION = {
  id: "conn1",
  userId: "u1",
  status: "active",
  settings: {},
  createdAt: "2026-01-01T00:00:00.000Z",
};

function memoryStore() {
  const links = new Map<string, LinkRecord>();
  const touches: unknown[] = [];
  const store: WebshopStore = {
    async touchConnection(_id, t) {
      touches.push(t);
    },
    async claim(c, userId, orderId, number, now) {
      if (links.has(`${c}/${orderId}`)) return false;
      links.set(`${c}/${orderId}`, {
        id: `l-${orderId}`, connectionId: c, userId, externalOrderId: orderId, externalOrderNumber: number,
        invoiceId: null, state: "processing", reasons: [], claimedAt: now.toISOString(),
      });
      return true;
    },
    async findLink(c, orderId) {
      return links.get(`${c}/${orderId}`) ?? null;
    },
    async takeOverClaim(link, now) {
      const cur = links.get(`${link.connectionId}/${link.externalOrderId}`);
      if (!cur || cur.claimedAt !== link.claimedAt) return false;
      cur.claimedAt = now.toISOString();
      cur.state = "processing";
      return true;
    },
    async release(c, orderId) {
      links.delete(`${c}/${orderId}`);
    },
    async complete(link, patch) {
      const cur = links.get(`${link.connectionId}/${link.externalOrderId}`)!;
      Object.assign(cur, patch);
    },
    async list() {
      return { items: [...links.values()], total: links.size };
    },
  };
  return { store, links, touches };
}

function deps(over: Partial<ProcessDeps> = {}) {
  const m = memoryStore();
  const calls = { create: 0, finalize: 0, markPaid: 0, nav: 0 };
  const d: ProcessDeps = {
    store: m.store,
    now: () => NOW,
    env: {},
    getCompany: async () =>
      ({ vatExempt: false, navEnvironment: "demo", name: "S", taxNumber: "1", country: "HU" }) as never,
    isProfileComplete: () => true,
    lookupTaxpayer: async () => null,
    createDraft: async (_u, input) => {
      calls.create += 1;
      return { id: "inv1", invoiceNumber: "", status: "draft", currency: input.currency, exchangeRate: input.currency === "HUF" ? undefined : 380, lineItems: [], issueDate: "2026-12-05" } as never;
    },
    finalize: async () => {
      calls.finalize += 1;
      return { ok: true, invoice: { id: "inv1", invoiceNumber: "INV-1", status: "unpaid" } as never };
    },
    markPaid: async () => {
      calls.markPaid += 1;
      return { id: "inv1", invoiceNumber: "INV-1", status: "paid" } as never;
    },
    autoSubmitNav: async () => {
      calls.nav += 1;
      return null;
    },
    ...over,
  };
  return { d, calls, ...m };
}

describe("processWebshopOrder", () => {
  it("default (gate off): creates a draft, never finalizes, never touches NAV", async () => {
    const { d, calls, links } = deps();
    const res = await processWebshopOrder(CONNECTION, baseOrder(), d);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ outcome: "draft", duplicate: false });
    expect((res.body as { reasons: { code: string }[] }).reasons.map((r) => r.code)).toContain("autoFinalizeDisabled");
    expect(calls).toEqual({ create: 1, finalize: 0, markPaid: 0, nav: 0 });
    expect(links.get("conn1/1241")?.state).toBe("draft");
  });

  it("gate on + certain order: finalizes, marks paid, submits to NAV", async () => {
    const { d, calls } = deps({ env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" } });
    const res = await processWebshopOrder(CONNECTION, baseOrder(), d);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ outcome: "finalized", reasons: [], invoice: { number: "INV-1" } });
    expect(calls).toMatchObject({ create: 1, finalize: 1, markPaid: 1, nav: 1 });
  });

  it("connection setting autoFinalize=false keeps drafts even with the gate on", async () => {
    const { d, calls } = deps({ env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" } });
    const res = await processWebshopOrder({ ...CONNECTION, settings: { autoFinalize: false } }, baseOrder(), d);
    expect(res.body).toMatchObject({ outcome: "draft" });
    expect(calls.finalize).toBe(0);
  });

  it("duplicate order returns the stored result and creates nothing", async () => {
    const t = deps();
    await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    const again = await processWebshopOrder(CONNECTION, baseOrder({ order: { ...baseOrder().order, total: 1 } }), t.d);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ duplicate: true, outcome: "draft" });
    expect(t.calls.create).toBe(1);
  });

  it("fresh in-flight claim -> 409 orderInProgress with Retry-After", async () => {
    const t = deps();
    await t.store.claim("conn1", "u1", "1241", "1241", new Date(NOW.getTime() - 30_000));
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "orderInProgress" });
    expect(res.headers?.["Retry-After"]).toBe("5");
  });

  it("stale claim is taken over", async () => {
    const t = deps();
    await t.store.claim("conn1", "u1", "1241", "1241", new Date(NOW.getTime() - 10 * 60_000));
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(res.status).toBe(201);
    expect(t.calls.create).toBe(1);
  });

  it("an unexpected error releases the claim so a retry can run", async () => {
    const t = deps({
      createDraft: async () => {
        throw new Error("boom");
      },
    });
    await expect(processWebshopOrder(CONNECTION, baseOrder(), t.d)).rejects.toThrow("boom");
    expect(t.links.size).toBe(0);
  });

  it("test mode is a dry run: nothing created, no link row", async () => {
    const t = deps({ env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" } });
    const res = await processWebshopOrder(CONNECTION, { ...baseOrder(), mode: "test" }, t.d);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ outcome: "dryRun", wouldBe: "finalized", invoice: null });
    expect(t.calls).toEqual({ create: 0, finalize: 0, markPaid: 0, nav: 0 });
    expect(t.links.size).toBe(0);
  });

  it("a discarded order stays discarded; force reopens it as a draft, never finalized", async () => {
    const t = deps({ env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" } });
    await t.store.claim("conn1", "u1", "1241", "1241", NOW);
    t.links.get("conn1/1241")!.state = "discarded";
    const dup = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(dup.body).toMatchObject({ outcome: "discarded", duplicate: true });
    const forced = await processWebshopOrder(CONNECTION, { ...baseOrder(), force: true }, t.d);
    expect(forced.body).toMatchObject({ outcome: "draft" });
    expect(t.calls.finalize).toBe(0);
  });

  it("finalize failing on the seller profile keeps the draft with a blocking reason", async () => {
    const t = deps({
      env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" },
      finalize: async () => ({ ok: false, reason: "company_profile_incomplete", missingFields: ["name"] }),
    });
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(res.body).toMatchObject({ outcome: "draft" });
    expect((res.body as { reasons: { code: string }[] }).reasons.map((r) => r.code)).toContain("companyProfileIncomplete");
  });

  it("non-HUF order without a resolved rate stays a draft (exchangeRateMissing)", async () => {
    const o = baseOrder({
      order: { ...baseOrder().order, currency: "EUR", total: 127, totalTax: 27 },
      lines: [{ type: "product", name: "x", quantity: 1, netTotal: 100, taxTotal: 27 }],
    });
    const t = deps({
      env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" },
      createDraft: async () => ({ id: "inv1", invoiceNumber: "", status: "draft", currency: "EUR", lineItems: [] }) as never,
    });
    const res = await processWebshopOrder(CONNECTION, o, t.d);
    expect((res.body as { reasons: { code: string }[] }).reasons.map((r) => r.code)).toContain("exchangeRateMissing");
    expect(t.calls.finalize).toBe(0);
  });

  it("looks up B2B tax numbers only with a locally valid number and never for private persons", async () => {
    const lookup = jest.fn(async () => ({ name: "NAV Kft.", taxNumber: "x", country: "HU" }));
    const t = deps({ lookupTaxpayer: lookup });
    await processWebshopOrder(CONNECTION, baseOrder(), t.d); // private person
    expect(lookup).not.toHaveBeenCalled();
    const bad = baseOrder();
    await processWebshopOrder(
      CONNECTION,
      { ...bad, order: { ...bad.order, id: "2" }, buyer: { ...bad.buyer, isCompany: true, taxNumber: "123" } },
      t.d
    );
    expect(lookup).not.toHaveBeenCalled();
  });

  it("a lookup failure or timeout degrades to taxNumberUnverified, not an error", async () => {
    const t = deps({
      lookupTaxpayer: async () => {
        throw new Error("NAV down");
      },
    });
    const b = baseOrder();
    const w = [9, 7, 3, 1, 9, 7, 3];
    const seven = "1357924";
    const sum = seven.split("").reduce((a, ch, i) => a + Number(ch) * w[i], 0);
    const tax = `${seven}${(10 - (sum % 10)) % 10}-2-43`;
    const res = await processWebshopOrder(
      CONNECTION,
      { ...b, buyer: { ...b.buyer, isCompany: true, companyName: "X Kft.", taxNumber: tax } },
      t.d
    );
    expect(res.status).toBe(201);
    expect((res.body as { reasons: { code: string }[] }).reasons.map((r) => r.code)).toContain("taxNumberUnverified");
  });
});
