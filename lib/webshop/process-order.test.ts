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
  const key = (c: string, o: string) => `${c}/${o}`;
  // Compare-and-set on the claim token (claimedAt), like the Postgres store.
  const owned = (link: LinkRecord) => links.get(key(link.connectionId, link.externalOrderId))?.claimedAt === link.claimedAt;
  const cur = (link: LinkRecord) => links.get(key(link.connectionId, link.externalOrderId))!;
  const store: WebshopStore = {
    async touchConnection(_id, t) {
      touches.push(t);
    },
    async claim(c, userId, orderId, number, now) {
      if (links.has(key(c, orderId))) return null;
      const rec: LinkRecord = {
        id: `l-${orderId}`, connectionId: c, userId, externalOrderId: orderId, externalOrderNumber: number ?? null,
        invoiceId: null, state: "processing", reasons: [], claimedAt: now.toISOString(), lastError: null,
      };
      links.set(key(c, orderId), rec);
      return { ...rec };
    },
    async findLink(c, orderId) {
      const l = links.get(key(c, orderId));
      return l ? { ...l } : null;
    },
    async takeOverClaim(link, now) {
      if (!owned(link)) return null;
      Object.assign(cur(link), { claimedAt: now.toISOString(), state: "processing", lastError: null });
      return { ...cur(link) };
    },
    async release(link) {
      if (owned(link) && cur(link).invoiceId === null && cur(link).state === "processing") {
        links.delete(key(link.connectionId, link.externalOrderId));
      }
    },
    async attachInvoice(link, invoiceId) {
      if (!owned(link)) return false;
      cur(link).invoiceId = invoiceId;
      return true;
    },
    async recordError(link, message) {
      if (!owned(link)) return false;
      cur(link).lastError = message;
      return true;
    },
    async complete(link, patch) {
      if (!owned(link)) return false;
      Object.assign(cur(link), patch);
      return true;
    },
    async list() {
      return { items: [...links.values()], total: links.size };
    },
  };
  return { store, links, touches };
}

function deps(over: Partial<ProcessDeps> = {}) {
  const m = memoryStore();
  const invoices = new Map<string, Record<string, unknown>>();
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
      const inv = { id: `inv${calls.create}`, invoiceNumber: "", status: "draft", currency: input.currency, exchangeRate: input.currency === "HUF" ? undefined : 380, lineItems: [], issueDate: "2026-12-05" };
      invoices.set(inv.id, inv);
      return inv as never;
    },
    getInvoice: async (_u, id) => (invoices.get(id) as never) ?? null,
    deleteDraft: async (_u, id) => {
      invoices.delete(id);
    },
    finalize: async (_u, id) => {
      calls.finalize += 1;
      const inv = { ...invoices.get(id), invoiceNumber: "INV-1", status: "unpaid" };
      invoices.set(id, inv);
      return { ok: true, invoice: inv as never };
    },
    markPaid: async (_u, id) => {
      calls.markPaid += 1;
      const inv = { ...invoices.get(id), status: "paid" };
      invoices.set(id, inv);
      return inv as never;
    },
    autoSubmitNav: async () => {
      calls.nav += 1;
      return null;
    },
    ...over,
  };
  return { d, calls, invoices, ...m };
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

  it("an error BEFORE any draft exists releases the claim so a retry can run", async () => {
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

describe("claim ownership and exactly-once draft creation", () => {
  it("a throw after createDraft keeps the claim and the retry resumes: exactly one draft", async () => {
    let fail = true;
    const t = deps({
      env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" },
      finalize: async (_u, id) => {
        if (fail) throw new Error("finalize blew up");
        return { ok: true, invoice: { ...(t.invoices.get(id) as object), invoiceNumber: "INV-1", status: "unpaid" } as never };
      },
    });
    await expect(processWebshopOrder(CONNECTION, baseOrder(), t.d)).rejects.toThrow("finalize blew up");
    const link = t.links.get("conn1/1241")!;
    expect(link).toMatchObject({ state: "processing", invoiceId: "inv1", lastError: "finalize blew up" });

    fail = false;
    // Immediate retry is allowed because the previous owner recorded an error.
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ outcome: "finalized", invoice: { id: "inv1" } });
    expect(t.calls.create).toBe(1);
    expect(t.invoices.size).toBe(1);
  });

  it("a stale takeover racing the first request still yields exactly one invoice", async () => {
    let releaseA!: () => void;
    const gate = new Promise<void>((r) => (releaseA = r));
    let first = true;
    const t = deps();
    const baseCreate = t.d.createDraft;
    t.d.createDraft = async (u, input) => {
      if (first) {
        first = false;
        const inv = await baseCreate(u, input); // A's draft exists but A is slow to attach
        await gate;
        return inv;
      }
      return baseCreate(u, input);
    };
    const a = processWebshopOrder(CONNECTION, baseOrder(), t.d);
    await new Promise((r) => setTimeout(r, 0));
    // 3 minutes later the plugin retries; B finds A's claim stale and takes over.
    const later = { ...t.d, now: () => new Date(NOW.getTime() + 3 * 60_000) };
    const b = await processWebshopOrder(CONNECTION, baseOrder(), later);
    expect(b.status).toBe(201);
    releaseA();
    const aRes = await a;
    expect(aRes.status).toBe(409); // A lost the claim and did not touch the link
    expect(t.invoices.size).toBe(1); // A's orphan draft was removed
    expect(t.links.get("conn1/1241")?.state).toBe("draft");
  });

  it("a stale owner can neither release nor complete a newer owner's claim", async () => {
    const t = deps();
    const old = (await t.store.claim("conn1", "u1", "9", "9", NOW))!;
    const fresh = (await t.store.takeOverClaim(old, new Date(NOW.getTime() + 1000)))!;
    await t.store.release(old);
    expect(t.links.has("conn1/9")).toBe(true);
    expect(await t.store.complete(old, { state: "draft" })).toBe(false);
    expect(await t.store.complete(fresh, { state: "draft" })).toBe(true);
  });

  it("a refund parked before the order arrived keeps it a draft with orderRefunded and is applied", async () => {
    const applied: unknown[] = [];
    const { d, calls, links } = deps({
      env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" },
      pendingRefunds: async () => [{ refundId: "r_1" }],
      applyPendingRefunds: async (_l, c, o, n) => void applied.push([c, o, n]),
    });
    const res = await processWebshopOrder(CONNECTION, baseOrder(), d);
    expect(res.body).toMatchObject({ outcome: "draft" });
    expect((res.body as { reasons: { code: string; blocking: boolean }[] }).reasons).toContainEqual({ code: "orderRefunded", blocking: false });
    expect(calls.finalize).toBe(0);
    expect(links.get("conn1/1241")?.state).toBe("draft");
    expect(applied).toEqual([["conn1", "1241", [{ refundId: "r_1" }]]]);
  });

  it("a refund recorded on the processing link also forces a draft", async () => {
    const t = deps({ env: { WEBSHOP_AUTO_FINALIZE_ENABLED: "true" } });
    const realFind = t.store.findLink;
    t.store.findLink = async (c, o) => {
      const l = await realFind(c, o);
      return l ? { ...l, refundState: "reported" } : l;
    };
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect(res.body).toMatchObject({ outcome: "draft" });
    expect(t.calls.finalize).toBe(0);
  });
});

describe("reviewUrl", () => {
  it("is an absolute URL to the real review route, built from BETTER_AUTH_URL", async () => {
    const t = deps({ env: { BETTER_AUTH_URL: "https://app.example.test/" } });
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect((res.body as { reviewUrl: string }).reviewUrl).toBe("https://app.example.test/invoices/webshop");
  });

  it("uses EXPO_PUBLIC_AUTH_BASE_URL when BETTER_AUTH_URL is unset", async () => {
    const t = deps({ env: { EXPO_PUBLIC_AUTH_BASE_URL: "https://staging.example.test" } });
    const res = await processWebshopOrder(CONNECTION, baseOrder(), t.d);
    expect((res.body as { reviewUrl: string }).reviewUrl).toBe("https://staging.example.test/invoices/webshop");
  });

  it("falls back to the production app origin, never a request host", async () => {
    const res = await processWebshopOrder(CONNECTION, baseOrder(), deps().d);
    expect((res.body as { reviewUrl: string }).reviewUrl).toBe("https://www.invohub.hu/invoices/webshop");
  });
});
