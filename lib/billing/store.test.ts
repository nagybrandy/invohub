jest.mock("@/db", () => ({ db: { select: jest.fn(), insert: jest.fn(), update: jest.fn(), delete: jest.fn() } }));
jest.mock("@/lib/id", () => ({ createId: () => "id-1" }));

import { db } from "@/db";
import { PgDialect } from "drizzle-orm/pg-core";
import { claimStripeEvent, completeStripeEvent, countDocumentsThisMonth, getBillingAccount, STALE_CLAIM_MS } from "@/lib/billing/store";

const mockDb = db as unknown as Record<"select" | "insert" | "update" | "delete", jest.Mock>;
const dialect = new PgDialect();
const render = (w: unknown) => dialect.sqlToQuery(w as never);

/** A select executor whose successive select() calls yield the queued results. */
function fakeExecutor(results: unknown[][]) {
  const wheres: unknown[] = [];
  const locks: string[] = [];
  const exec = {
    select: jest.fn(() => {
      const rows = results.shift() ?? [];
      const c: Record<string, unknown> = {};
      c.from = () => c;
      c.where = (w: unknown) => {
        wheres.push(w);
        return c;
      };
      c.for = (mode: string) => {
        locks.push(mode);
        return c;
      };
      c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(rows).then(res, rej);
      return c;
    }),
  };
  return { exec, wheres, locks };
}

describe("claimStripeEvent", () => {
  const insertReturning = (rows: unknown[]) =>
    mockDb.insert.mockReturnValue({ values: () => ({ onConflictDoNothing: () => ({ returning: async () => rows }) }) });
  const updateReturning = (rows: unknown[]) => {
    const where = jest.fn(() => ({ returning: async () => rows }));
    mockDb.update.mockReturnValue({ set: () => ({ where }) });
    return where;
  };
  beforeEach(() => jest.clearAllMocks());

  it("claims a brand-new event", async () => {
    insertReturning([{ id: "evt_1" }]);
    expect(await claimStripeEvent("evt_1", "invoice.paid")).toBe(true);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("reclaims an event whose earlier claim never completed and is older than 5 minutes", async () => {
    insertReturning([]);
    const where = updateReturning([{ id: "evt_1" }]);
    const now = new Date("2026-12-10T10:00:00Z");
    expect(await claimStripeEvent("evt_1", "invoice.paid", now)).toBe(true);
    const q = render((where.mock.calls[0] as unknown[])[0]);
    expect(q.sql).toContain("completed_at");
    expect(q.params).toContain(new Date(now.getTime() - STALE_CLAIM_MS).toISOString());
    expect(STALE_CLAIM_MS).toBe(5 * 60 * 1000);
  });

  it("treats a completed or fresh-claimed event as a duplicate", async () => {
    insertReturning([]);
    updateReturning([]);
    expect(await claimStripeEvent("evt_1", "invoice.paid")).toBe(false);
  });

  it("completeStripeEvent stamps completed_at", async () => {
    const set = jest.fn(() => ({ where: async () => undefined }));
    mockDb.update.mockReturnValue({ set });
    await completeStripeEvent("evt_1");
    expect(set).toHaveBeenCalledWith({ completedAt: expect.any(Date) });
  });
});

describe("countDocumentsThisMonth", () => {
  it("counts by the server issued_at (fallback created_at) inside the Budapest month, not by issue_date", async () => {
    const { exec, wheres } = fakeExecutor([[{ n: 2 }], [{ n: 1 }]]);
    const n = await countDocumentsThisMonth("u1", new Date("2026-12-10T10:00:00Z"), exec as never);
    expect(n).toBe(3);
    const q = render(wheres[0]);
    expect(q.sql).toContain("issued_at");
    expect(q.sql).not.toContain("issue_date");
    expect(q.params).toContainEqual(new Date("2026-11-30T23:00:00.000Z"));
    expect(q.params).toContainEqual(new Date("2026-12-31T23:00:00.000Z"));
  });

  it("does not count storno/helyesbítő that reference an original document", async () => {
    const { exec, wheres } = fakeExecutor([[{ n: 0 }], [{ n: 0 }]]);
    await countDocumentsThisMonth("u1", new Date(), exec as never);
    const q = render(wheres[0]);
    expect(q.sql).toContain("original_invoice_id");
    expect(q.sql).toContain("modifies_invoice_id");
  });
});

describe("getBillingAccount", () => {
  it("inside a transaction, locks the account row (no key update) before counting, on the tx handle", async () => {
    const { exec, locks } = fakeExecutor([[{ createdAt: new Date("2026-11-01") }], [], [{ n: 4 }], [{ n: 0 }]]);
    const account = await getBillingAccount("u1", new Date("2026-12-10T10:00:00Z"), exec as never);
    expect(locks).toEqual(["no key update"]);
    expect(account?.documentsThisMonth).toBe(4);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("without a transaction takes no lock", async () => {
    const { exec, locks } = fakeExecutor([[{ createdAt: new Date("2026-11-01") }], [], [{ n: 0 }], [{ n: 0 }]]);
    mockDb.select.mockImplementation(exec.select);
    await getBillingAccount("u1", new Date());
    expect(locks).toEqual([]);
  });
});
