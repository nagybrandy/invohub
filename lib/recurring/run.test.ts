jest.mock("@/lib/notifications/service", () => ({ createNotificationOnce: jest.fn().mockResolvedValue(true) }));
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));

import { createNotificationOnce } from "@/lib/notifications/service";
import { reportError } from "@/lib/monitoring/report-error";
import { snapshotLines } from "@/lib/recurring/build-draft";
import { runRecurringInvoices, type DueTemplate, type RecurringStore, type RecurringTx } from "@/lib/recurring/run";
import { makeLineItem } from "@/__tests__/fixtures/invoices";

const mockNotify = createNotificationOnce as jest.Mock;

function makeTemplate(over: Partial<DueTemplate> = {}): DueTemplate {
  return {
    id: "t1",
    userId: "u1",
    companyId: "co1",
    clientId: "c1",
    clientName: "Acme",
    documentType: "invoice",
    currency: "HUF",
    language: null,
    paymentMethod: "transfer",
    paymentTermDays: 8,
    notes: null,
    lineItems: snapshotLines([makeLineItem()]),
    frequency: "monthly",
    startDate: "2027-01-15",
    endDate: null,
    maxOccurrences: null,
    occurrencesCreated: 0,
    nextRunDate: "2027-01-15",
    ...over,
  };
}

/** In-memory store with a real unique (template, period) key and rollback on throw. */
function makeStore(templates: DueTemplate[], opts: { clients?: Record<string, boolean>; failInsertFor?: string } = {}) {
  const state = {
    templates: new Map(templates.map((t) => [t.id, { ...t, status: "active" as string, pausedReason: null as string | null }])),
    runs: new Map<string, { id: string; status: string; invoiceId?: string; periodDate: string }>(),
    drafts: [] as { userId: string; draft: any }[],
    transactions: 0,
  };
  let lock: Promise<void> = Promise.resolve();
  const store: RecurringStore = {
    async selectDue(today, limit) {
      return [...state.templates.values()]
        .filter((t) => t.status === "active" && t.nextRunDate !== null && t.nextRunDate <= today)
        .sort((a, b) => (a.nextRunDate! + a.id).localeCompare(b.nextRunDate! + b.id))
        .slice(0, limit)
        .map((t) => ({ ...t }));
    },
    async transaction<T>(fn: (tx: RecurringTx) => Promise<T>): Promise<T> {
      // Postgres makes a second transaction wait on the first's unique-key /
      // row lock; model that by serializing the fake transactions.
      const prev = lock;
      let release!: () => void;
      lock = new Promise<void>((r) => (release = r));
      await prev;
      try {
        return await runTx(fn);
      } finally {
        release();
      }
    },
  };
  async function runTx<T>(fn: (tx: RecurringTx) => Promise<T>): Promise<T> {
    {
      state.transactions += 1;
      const undo: (() => void)[] = [];
      const tx: RecurringTx = {
        async lockTemplate(id) {
          const t = state.templates.get(id);
          return t
            ? { status: t.status, nextRunDate: t.nextRunDate, occurrencesCreated: t.occurrencesCreated, maxOccurrences: t.maxOccurrences }
            : null;
        },
        async loadClient(_u, clientId) {
          if (opts.clients && opts.clients[clientId] === false) return null;
          return { id: clientId, name: "Live Acme", taxNumber: null, euVatNumber: null, address: "A", city: "B", zipCode: "1", country: "HU" };
        },
        async pauseTemplate(id, reason) {
          const t = state.templates.get(id)!;
          const prev = { status: t.status, pausedReason: t.pausedReason };
          t.status = "paused";
          t.pausedReason = reason;
          undo.push(() => Object.assign(t, prev));
        },
        async recordMissed(id, _u, dates) {
          const inserted: string[] = [];
          for (const d of dates) {
            const key = `${id}:${d}`;
            if (!state.runs.has(key)) {
              state.runs.set(key, { id: `r-${key}`, status: "missed", periodDate: d });
              undo.push(() => state.runs.delete(key));
              inserted.push(d);
            }
          }
          return inserted;
        },
        async claimRun(id, _u, period) {
          const key = `${id}:${period}`;
          if (state.runs.has(key)) return null;
          state.runs.set(key, { id: `r-${key}`, status: "created", periodDate: period });
          undo.push(() => state.runs.delete(key));
          return `r-${key}`;
        },
        async insertDraft(userId, draft) {
          if (opts.failInsertFor === userId) throw new Error("db down");
          state.drafts.push({ userId, draft });
          undo.push(() => state.drafts.pop());
        },
        async linkRunInvoice(runId, invoiceId) {
          for (const r of state.runs.values()) if (r.id === runId) r.invoiceId = invoiceId;
        },
        async advanceTemplate(id, expected, patch) {
          const t = state.templates.get(id)!;
          if (t.nextRunDate !== expected) return false;
          const prev = { nextRunDate: t.nextRunDate, status: t.status, occurrencesCreated: t.occurrencesCreated };
          t.nextRunDate = patch.nextRunDate;
          t.status = patch.status;
          if (patch.created) t.occurrencesCreated += 1;
          undo.push(() => Object.assign(t, prev));
          return true;
        },
      };
      try {
        return await fn(tx);
      } catch (e) {
        undo.reverse().forEach((u) => u());
        throw e;
      }
    }
  }
  return { store, state };
}

const NOW = new Date("2027-01-15T04:00:00.000Z"); // 05:00 Budapest, same day

beforeEach(() => jest.clearAllMocks());

describe("runRecurringInvoices", () => {
  it("creates a draft, advances the template and notifies once per period", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ processed: 1, created: 1, skipped: 0, failed: 0, truncated: false });
    expect(state.drafts).toHaveLength(1);
    const d = state.drafts[0];
    expect(d.draft).toMatchObject({ status: "draft", invoiceNumber: "", clientName: "Live Acme", issueDate: "2027-01-15" });
    expect(d.draft.fulfillmentDate).toBeUndefined();
    const t = state.templates.get("t1")!;
    expect(t.nextRunDate).toBe("2027-02-15");
    expect(t.occurrencesCreated).toBe(1);
    expect([...state.runs.values()][0]).toMatchObject({ status: "created", invoiceId: d.draft.id });
    expect(mockNotify).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        type: "recurring_draft",
        referenceKey: "recurring:t1:2027-01-15",
        href: `/invoices/${d.draft.id}/edit`,
      })
    );
  });

  it("is idempotent: a second run the same day creates nothing", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    await runRecurringInvoices(NOW, { store });
    const second = await runRecurringInvoices(NOW, { store });
    expect(second).toMatchObject({ processed: 0, created: 0 });
    expect(state.drafts).toHaveLength(1);
  });

  it("a template paused between selectDue and processing gets no draft and stays paused", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const realSelect = store.selectDue;
    store.selectDue = async (today, limit) => {
      const rows = await realSelect(today, limit);
      state.templates.get("t1")!.status = "paused"; // user pauses after the cron read the row
      return rows;
    };
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ created: 0, failed: 0, skipped: 1 });
    expect(state.drafts).toHaveLength(0);
    expect(state.runs.size).toBe(0);
    expect(state.templates.get("t1")).toMatchObject({ status: "paused", nextRunDate: "2027-01-15" });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("a template whose next_run_date changed (edited / already advanced) is skipped", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const realSelect = store.selectDue;
    store.selectDue = async (today, limit) => {
      const rows = await realSelect(today, limit);
      state.templates.get("t1")!.nextRunDate = "2027-02-15";
      return rows;
    };
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ created: 0, skipped: 1 });
    expect(state.drafts).toHaveLength(0);
  });

  it("two concurrent runs claim the period once: exactly one draft", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const [a, b] = await Promise.all([runRecurringInvoices(NOW, { store }), runRecurringInvoices(NOW, { store })]);
    expect(a.created + b.created).toBe(1);
    expect(state.drafts).toHaveLength(1);
    expect(a.skipped + b.skipped).toBe(1);
  });

  it("an already-recorded period (run row exists) yields no draft and the schedule moves on", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    state.runs.set("t1:2027-01-15", { id: "x", status: "created", periodDate: "2027-01-15" });
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ created: 0, skipped: 1, failed: 0 });
    expect(state.drafts).toHaveLength(0);
    expect(state.templates.get("t1")!.nextRunDate).toBe("2027-02-15");
  });

  it("catch-up: creates only the latest period, records earlier ones as missed (not skipped)", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const res = await runRecurringInvoices(new Date("2027-03-20T04:00:00Z"), { store });
    expect(res).toMatchObject({ created: 1, missed: 2 });
    expect(state.drafts).toHaveLength(1);
    expect(state.drafts[0].draft.issueDate).toBe("2027-03-20");
    const runs = [...state.runs.values()];
    expect(runs.filter((r) => r.status === "missed").map((r) => r.periodDate)).toEqual(["2027-01-15", "2027-02-15"]);
    expect(runs.filter((r) => r.status === "skipped")).toHaveLength(0);
    expect(runs.filter((r) => r.status === "missed").every((r) => !r.invoiceId)).toBe(true);
    expect(runs.find((r) => r.status === "created")?.periodDate).toBe("2027-03-15");
    expect(state.templates.get("t1")!.nextRunDate).toBe("2027-04-15");
    // the draft notification no longer mentions skipped periods
    expect(mockNotify).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        referenceKey: "recurring:t1:2027-03-15",
        body: expect.not.stringContaining("Skipped"),
      })
    );
    // second notification for the missed periods
    expect(mockNotify).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        type: "recurring_draft",
        referenceKey: "recurring-missed:t1:2027-02-15",
        href: "/invoices/recurring?missed=t1",
        title: expect.stringContaining("recurringMissedTitle"),
        body: expect.stringMatching(/recurringMissedBody.*"count":2/),
      })
    );
    expect(mockNotify).toHaveBeenCalledTimes(2);
  });

  it("no missed notification and missed=0 when nothing was missed", async () => {
    const { store } = makeStore([makeTemplate()]);
    const res = await runRecurringInvoices(NOW, { store });
    expect(res.missed).toBe(0);
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it("re-running the same day after a catch-up adds no rows and no notification", async () => {
    const { store, state } = makeStore([makeTemplate()]);
    const later = new Date("2027-03-20T04:00:00Z");
    await runRecurringInvoices(later, { store });
    mockNotify.mockClear();
    const again = await runRecurringInvoices(later, { store });
    expect(again).toMatchObject({ processed: 0, missed: 0 });
    expect(state.runs.size).toBe(3);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("finishes the template after the last occurrence (count and end date)", async () => {
    const a = makeStore([makeTemplate({ maxOccurrences: 1 })]);
    await runRecurringInvoices(NOW, { store: a.store });
    expect(a.state.templates.get("t1")).toMatchObject({ status: "finished", nextRunDate: null });
    const b = makeStore([makeTemplate({ endDate: "2027-01-15" })]);
    await runRecurringInvoices(NOW, { store: b.store });
    expect(b.state.templates.get("t1")).toMatchObject({ status: "finished", nextRunDate: null });
    // a finished template is never selected again
    expect((await runRecurringInvoices(new Date("2027-06-01T04:00:00Z"), { store: b.store })).processed).toBe(0);
  });

  it("uses the count under the row lock: a missed-period create that committed after selectDue still finishes the template at the max", async () => {
    const { store, state } = makeStore([makeTemplate({ maxOccurrences: 2 })]);
    const realSelect = store.selectDue;
    store.selectDue = async (today, limit) => {
      const rows = await realSelect(today, limit); // read with occurrencesCreated 0
      state.templates.get("t1")!.occurrencesCreated = 1; // a missed-run create commits before the cron locks the row
      return rows;
    };
    await runRecurringInvoices(NOW, { store });
    expect(state.drafts).toHaveLength(1);
    expect(state.templates.get("t1")).toMatchObject({ occurrencesCreated: 2, status: "finished", nextRunDate: null });
  });

  it("partner missing: pauses, notifies, counts as skipped not failed, no draft", async () => {
    const { store, state } = makeStore([makeTemplate()], { clients: { c1: false } });
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ created: 0, skipped: 1, failed: 0 });
    expect(state.templates.get("t1")).toMatchObject({ status: "paused", pausedReason: "partner_missing" });
    expect(state.drafts).toHaveLength(0);
    expect(state.runs.size).toBe(0);
    expect(mockNotify).toHaveBeenCalledWith("u1", expect.objectContaining({ referenceKey: "recurring-partner-missing:t1" }));
  });

  it("a failing template does not stop the others and keeps its next_run_date", async () => {
    const { store, state } = makeStore(
      [makeTemplate({ id: "bad", userId: "ubad" }), makeTemplate({ id: "good", userId: "ugood" })],
      { failInsertFor: "ubad" }
    );
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ processed: 2, created: 1, failed: 1 });
    expect(res.failures.map((f) => f.id)).toEqual(["bad"]);
    expect(state.templates.get("bad")!.nextRunDate).toBe("2027-01-15");
    expect(state.runs.has("bad:2027-01-15")).toBe(false); // claim rolled back, retry is safe
    expect(state.drafts).toHaveLength(1);
  });

  it("a notification failure is reported but keeps the draft", async () => {
    mockNotify.mockRejectedValueOnce(new Error("notif down"));
    const { store, state } = makeStore([makeTemplate()]);
    const res = await runRecurringInvoices(NOW, { store });
    expect(res).toMatchObject({ created: 1, failed: 0 });
    expect(state.drafts).toHaveLength(1);
    expect(reportError).toHaveBeenCalled();
  });

  it("truncates at the template limit", async () => {
    const many = Array.from({ length: 5 }, (_, i) => makeTemplate({ id: `t${i}`, userId: `u${i}` }));
    const { store, state } = makeStore(many);
    const res = await runRecurringInvoices(NOW, { store, limit: 3 });
    expect(res).toMatchObject({ processed: 3, created: 3, truncated: true });
    expect(state.drafts).toHaveLength(3);
    // the next run continues with the rest
    const next = await runRecurringInvoices(NOW, { store, limit: 3 });
    expect(next).toMatchObject({ processed: 2, created: 2, truncated: false });
  });

  it("stops starting new templates once the time budget is spent", async () => {
    const many = Array.from({ length: 4 }, (_, i) => makeTemplate({ id: `t${i}`, userId: `u${i}` }));
    const { store, state } = makeStore(many);
    let t = 0;
    const res = await runRecurringInvoices(NOW, { store, budgetMs: 40_000, nowMs: () => (t += 15_000) });
    // start=15s; elapsed 15s, 30s ok; 45s > 40s: the third template is not started
    expect(res.truncated).toBe(true);
    expect(res.processed).toBe(2);
    expect(state.drafts).toHaveLength(2);
  });
});
