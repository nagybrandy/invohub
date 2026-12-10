import { snapshotLines } from "@/lib/recurring/build-draft";
import { resolveMissedPeriods, type MissedStore, type MissedTemplate, type MissedTx } from "@/lib/recurring/missed";
import { makeLineItem } from "@/__tests__/fixtures/invoices";

const NOW = new Date("2027-03-20T10:00:00Z"); // today (Budapest) = 2027-03-20

function makeTemplate(over: Partial<MissedTemplate> = {}): MissedTemplate {
  return {
    id: "t1",
    userId: "u1",
    clientId: "c1",
    clientName: "Acme",
    documentType: "invoice",
    currency: "HUF",
    language: null,
    paymentMethod: "transfer",
    paymentTermDays: 8,
    notes: null,
    lineItems: snapshotLines([makeLineItem()]),
    maxOccurrences: null,
    occurrencesCreated: 1,
    status: "active",
    nextRunDate: "2027-04-15",
    ...over,
  };
}

/** In-memory store: real unique run key, guarded claims, row lock = serialised transactions, rollback on throw. */
function makeStore(opts: { template?: Partial<MissedTemplate>; runs?: Record<string, string>; clientMissing?: boolean } = {}) {
  const state = {
    template: makeTemplate(opts.template),
    runs: new Map<string, { id: string; status: string; invoiceId?: string }>(
      Object.entries(opts.runs ?? { "2027-01-15": "missed", "2027-02-15": "missed", "2027-03-15": "created" }).map(([d, status]) => [
        d,
        { id: `r-${d}`, status },
      ])
    ),
    drafts: [] as { userId: string; draft: any }[],
  };
  let lock: Promise<void> = Promise.resolve();
  const store: MissedStore = {
    async transaction<T>(fn: (tx: MissedTx) => Promise<T>): Promise<T> {
      const prev = lock;
      let release!: () => void;
      lock = new Promise<void>((r) => (release = r));
      await prev;
      const snapshot = {
        template: { ...state.template },
        runs: new Map([...state.runs].map(([k, v]) => [k, { ...v }])),
        drafts: [...state.drafts],
      };
      const tx: MissedTx = {
        async lockTemplate(userId, id) {
          return userId === state.template.userId && id === state.template.id ? { ...state.template } : null;
        },
        async loadRuns(_id, dates) {
          return dates.filter((d) => state.runs.has(d)).map((d) => ({ periodDate: d, status: state.runs.get(d)!.status }));
        },
        async dismissRuns(_id, dates) {
          const out: string[] = [];
          for (const d of dates) {
            const r = state.runs.get(d);
            if (r?.status === "missed") {
              r.status = "skipped";
              out.push(d);
            }
          }
          return out;
        },
        async loadClient(_u, clientId) {
          if (opts.clientMissing) return null;
          return { id: clientId, name: "Live Acme", taxNumber: null, euVatNumber: null, address: "A", city: "B", zipCode: "1", country: "HU" };
        },
        async claimMissedRun(_id, d) {
          const r = state.runs.get(d);
          if (!r || r.status !== "missed") return null;
          r.status = "created";
          return r.id;
        },
        async insertDraft(userId, draft) {
          state.drafts.push({ userId, draft });
        },
        async linkRunInvoice(runId, invoiceId) {
          for (const r of state.runs.values()) if (r.id === runId) r.invoiceId = invoiceId;
        },
        async addCreated(_id, count, finish) {
          state.template.occurrencesCreated += count;
          if (finish) {
            state.template.status = "finished";
            state.template.nextRunDate = null;
          }
        },
        async loadDto() {
          return {
            id: state.template.id,
            missedPeriods: [...state.runs].filter(([, r]) => r.status === "missed").map(([d]) => d).sort(),
          } as any;
        },
      };
      try {
        return await fn(tx);
      } catch (e) {
        state.template = snapshot.template;
        state.runs = snapshot.runs;
        state.drafts = snapshot.drafts;
        throw e;
      } finally {
        release();
      }
    },
  };
  return { store, state };
}

const run = (store: MissedStore, periodDates: string[], action: "create" | "dismiss", userId = "u1") =>
  resolveMissedPeriods(userId, "t1", { periodDates, action }, NOW, { store });

describe("resolveMissedPeriods: ownership", () => {
  it("404 for another billing account's template, nothing changed", async () => {
    const { store, state } = makeStore();
    expect(await run(store, ["2027-01-15"], "create", "other")).toEqual({ ok: false, status: 404, code: "notFound" });
    expect(state.drafts).toHaveLength(0);
    expect(state.runs.get("2027-01-15")!.status).toBe("missed");
  });
});

describe("resolveMissedPeriods: create", () => {
  it("creates an ordinary recurring draft (today, no fulfilment date), links the run, raises the count", async () => {
    const { store, state } = makeStore();
    const res = await run(store, ["2027-02-15", "2027-01-15"], "create");
    expect(res).toMatchObject({ ok: true });
    if (!res.ok) throw new Error();
    expect(res.value.created.map((c) => c.periodDate)).toEqual(["2027-01-15", "2027-02-15"]); // ascending
    expect(state.drafts).toHaveLength(2);
    const d = state.drafts[0].draft;
    expect(d).toMatchObject({ status: "draft", invoiceNumber: "", clientName: "Live Acme", issueDate: "2027-03-20", dueDate: "2027-03-28" });
    expect(d.fulfillmentDate).toBeUndefined();
    expect(state.runs.get("2027-01-15")).toMatchObject({ status: "created", invoiceId: d.id });
    expect(res.value.created[0].invoiceId).toBe(d.id);
    expect(state.template.occurrencesCreated).toBe(3);
    expect(state.template.nextRunDate).toBe("2027-04-15"); // untouched
    expect(res.value.template).toMatchObject({ missedPeriods: [] });
  });

  it("is idempotent: the same call twice creates one draft, the second returns the date as alreadyHandled", async () => {
    const { store, state } = makeStore();
    await run(store, ["2027-01-15"], "create");
    const second = await run(store, ["2027-01-15"], "create");
    expect(second).toMatchObject({ ok: true, value: { created: [], alreadyHandled: ["2027-01-15"] } });
    expect(state.drafts).toHaveLength(1);
    expect(state.template.occurrencesCreated).toBe(2);
  });

  it("two interleaved calls create one draft", async () => {
    const { store, state } = makeStore();
    const [a, b] = await Promise.all([run(store, ["2027-01-15"], "create"), run(store, ["2027-01-15"], "create")]);
    expect(state.drafts).toHaveLength(1);
    const handled = [a, b].map((r) => (r.ok ? r.value.alreadyHandled.length : -1));
    expect(handled.sort()).toEqual([0, 1]);
  });

  it("a claim lost to another actor goes to alreadyHandled without a draft", async () => {
    const { store, state } = makeStore();
    const realTx = store.transaction.bind(store);
    store.transaction = (fn) =>
      realTx((tx) =>
        fn({
          ...tx,
          // another tab dismissed the row between loadRuns and the claim
          claimMissedRun: async (id, d) => {
            state.runs.get(d)!.status = "skipped";
            return tx.claimMissedRun(id, d);
          },
        })
      );
    const res = await run(store, ["2027-01-15"], "create");
    expect(res).toMatchObject({ ok: true, value: { created: [], alreadyHandled: ["2027-01-15"] } });
    expect(state.drafts).toHaveLength(0);
  });

  it("a dismissed date cannot be created afterwards", async () => {
    const { store, state } = makeStore();
    await run(store, ["2027-01-15"], "dismiss");
    const res = await run(store, ["2027-01-15"], "create");
    expect(res).toMatchObject({ ok: true, value: { created: [], alreadyHandled: ["2027-01-15"] } });
    expect(state.drafts).toHaveLength(0);
  });

  it("works on a paused template and leaves next_run_date alone", async () => {
    const { store, state } = makeStore({ template: { status: "paused" } });
    const res = await run(store, ["2027-01-15"], "create");
    expect(res.ok).toBe(true);
    expect(state.template).toMatchObject({ status: "paused", nextRunDate: "2027-04-15" });
  });
});

describe("resolveMissedPeriods: validation inside the transaction", () => {
  it("unknown date -> 422 not_missed, nothing changed (even for the valid dates in the same call)", async () => {
    const { store, state } = makeStore();
    const res = await run(store, ["2027-01-15", "2027-01-16"], "create");
    expect(res).toEqual({ ok: false, status: 422, code: "not_missed" });
    expect(state.drafts).toHaveLength(0);
    expect(state.runs.get("2027-01-15")!.status).toBe("missed");
  });

  it("count limit: 3 requested with 2 remaining -> missed_exceeds_remaining, allowed 2, nothing changed", async () => {
    const { store, state } = makeStore({
      template: { maxOccurrences: 3, occurrencesCreated: 1 },
      runs: { "2027-01-15": "missed", "2027-02-15": "missed", "2027-03-15": "missed" },
    });
    const res = await run(store, ["2027-01-15", "2027-02-15", "2027-03-15"], "create");
    expect(res).toEqual({ ok: false, status: 422, code: "missed_exceeds_remaining", allowed: 2 });
    expect(state.drafts).toHaveLength(0);
    expect(state.template.occurrencesCreated).toBe(1);
  });

  it("limit reached: allowed 0 for create, but dismiss still works", async () => {
    const { store } = makeStore({ template: { maxOccurrences: 1, occurrencesCreated: 1, status: "finished", nextRunDate: null } });
    expect(await run(store, ["2027-01-15"], "create")).toMatchObject({ code: "missed_exceeds_remaining", allowed: 0 });
    expect(await run(store, ["2027-01-15"], "dismiss")).toMatchObject({ ok: true, value: { dismissed: ["2027-01-15"] } });
  });

  it("exactly reaching the count finishes the template", async () => {
    const { store, state } = makeStore({ template: { maxOccurrences: 3, occurrencesCreated: 1 } });
    const res = await run(store, ["2027-01-15", "2027-02-15"], "create");
    expect(res.ok).toBe(true);
    expect(state.template).toMatchObject({ occurrencesCreated: 3, status: "finished", nextRunDate: null });
  });

  it("no limit when max_occurrences is null", async () => {
    const { store, state } = makeStore({ template: { maxOccurrences: null, occurrencesCreated: 40 } });
    expect((await run(store, ["2027-01-15", "2027-02-15"], "create")).ok).toBe(true);
    expect(state.template.status).toBe("active");
  });

  it("partner missing -> 422 partner_missing, nothing changed", async () => {
    const { store, state } = makeStore({ clientMissing: true });
    expect(await run(store, ["2027-01-15"], "create")).toEqual({ ok: false, status: 422, code: "partner_missing" });
    expect(state.drafts).toHaveLength(0);
    expect(state.runs.get("2027-01-15")!.status).toBe("missed");
  });

  it("partner missing is not a problem when dismissing", async () => {
    const { store } = makeStore({ clientMissing: true });
    expect((await run(store, ["2027-01-15"], "dismiss")).ok).toBe(true);
  });
});

describe("resolveMissedPeriods: dismiss", () => {
  it("run -> skipped, no draft, count unchanged", async () => {
    const { store, state } = makeStore();
    const res = await run(store, ["2027-01-15", "2027-02-15"], "dismiss");
    expect(res).toMatchObject({ ok: true, value: { created: [], dismissed: ["2027-01-15", "2027-02-15"], alreadyHandled: [] } });
    expect(state.runs.get("2027-01-15")!.status).toBe("skipped");
    expect(state.drafts).toHaveLength(0);
    expect(state.template.occurrencesCreated).toBe(1);
  });

  it("already created / skipped rows are left alone and returned in alreadyHandled", async () => {
    const { store, state } = makeStore();
    const res = await run(store, ["2027-03-15", "2027-01-15"], "dismiss");
    expect(res).toMatchObject({ ok: true, value: { dismissed: ["2027-01-15"], alreadyHandled: ["2027-03-15"] } });
    expect(state.runs.get("2027-03-15")!.status).toBe("created");
  });
});
