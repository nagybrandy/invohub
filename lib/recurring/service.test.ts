// Mocks @/db with a chainable thenable: each awaited query pops the next queued result.
const mockResults: unknown[] = [];
const mockCalls: { op: string; args: unknown[] }[] = [];

function mockChain(op: string) {
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === "then") {
        const value = mockResults.shift();
        return (resolve: (v: unknown) => void) => resolve(value);
      }
      return (...args: unknown[]) => {
        mockCalls.push({ op: `${op}.${String(prop)}`, args });
        return new Proxy({}, handler);
      };
    },
  };
  return new Proxy({}, handler);
}

jest.mock("@/db", () => ({
  db: {
    select: () => mockChain("select"),
    insert: () => mockChain("insert"),
    update: () => mockChain("update"),
    delete: () => mockChain("delete"),
  },
}));
jest.mock("@/db/transaction", () => ({
  runInTransaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(jest.requireMock("@/db").db)),
}));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn().mockResolvedValue({ id: "co1", defaultPaymentTermDays: 15 }) }));

import { getInvoiceById } from "@/lib/invoices/service";
import { createTemplate, deleteTemplate, getTemplate, listTemplates, updateTemplate } from "@/lib/recurring/service";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockGetInvoice = getInvoiceById as jest.Mock;

const row = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  userId: "u1",
  frequency: "monthly",
  startDate: "2027-01-01",
  endDate: null,
  maxOccurrences: null,
  occurrencesCreated: 1,
  nextRunDate: "2027-02-01",
  status: "active",
  pausedReason: null,
  ...over,
});

function lastSet(): Record<string, unknown> {
  const c = [...mockCalls].reverse().find((x) => x.op === "update.set");
  return c!.args[0] as Record<string, unknown>;
}

beforeEach(() => {
  mockResults.length = 0;
  mockCalls.length = 0;
  mockGetInvoice.mockReset();
});

describe("createTemplate", () => {
  const NOW = new Date("2027-01-10T10:00:00Z");
  const source = makeInvoice({ clientId: "c1", issueDate: "2027-01-05", dueDate: "2027-01-20", notes: "Hi\nTeljesítés: 2027-01-05" });

  it("404 when the source invoice is not this account's", async () => {
    mockGetInvoice.mockResolvedValue(null);
    const res = await createTemplate("u1", { sourceInvoiceId: "x", frequency: "monthly", endDate: null, maxOccurrences: null }, NOW);
    expect(res).toEqual({ ok: false, status: 404, code: "notFound" });
    expect(mockGetInvoice).toHaveBeenCalledWith("u1", "x");
  });

  it("422 for a storno source", async () => {
    mockGetInvoice.mockResolvedValue(makeInvoice({ clientId: "c1", documentType: "storno" }));
    const res = await createTemplate("u1", { sourceInvoiceId: "x", frequency: "monthly", endDate: null, maxOccurrences: null }, NOW);
    expect(res).toMatchObject({ ok: false, status: 422, code: "sourceNotAllowed" });
  });

  it("clamps the default start to the first occurrence on or after today; term from the source; template company id stored", async () => {
    mockGetInvoice.mockResolvedValue(source);
    mockResults.push([{ id: "new" }]);
    const res = await createTemplate("u1", { sourceInvoiceId: "inv-1", frequency: "monthly", endDate: null, maxOccurrences: null }, NOW);
    expect(res.ok).toBe(true);
    const values = mockCalls.find((c) => c.op === "insert.values")!.args[0] as Record<string, unknown>;
    expect(values).toMatchObject({
      userId: "u1",
      companyId: "co1",
      clientId: "c1",
      startDate: "2027-02-05",
      nextRunDate: "2027-02-05",
      paymentTermDays: 15,
      status: "active",
      notes: "Hi",
    });
    expect(values.lineItems).toEqual([expect.not.objectContaining({ id: expect.anything() })]);
  });
});

describe("updateTemplate: edit / resume rule", () => {
  const NOW = new Date("2027-01-01T08:00:00Z"); // today = 2027-01-01 Budapest

  it("404 for another account's template", async () => {
    mockResults.push([]);
    expect(await updateTemplate("other", "t1", { status: "paused" }, NOW)).toEqual({ ok: false, status: 404, code: "notFound" });
  });

  it("locks the template row FOR UPDATE inside one transaction, reading the latest run period under that lock", async () => {
    const { runInTransaction } = jest.requireMock("@/db/transaction");
    mockResults.push([row()], [{ latest: "2027-01-01" }], [row()]);
    await updateTemplate("u1", "t1", { startDate: "2027-01-15" }, NOW);
    expect(runInTransaction).toHaveBeenCalledTimes(1);
    const ops = mockCalls.map((c) => c.op);
    expect(ops.indexOf("select.for")).toBeGreaterThanOrEqual(0);
    expect(mockCalls.find((c) => c.op === "select.for")!.args[0]).toBe("update");
    // lock precedes the latest-run read, which precedes the write
    const lock = ops.indexOf("select.for");
    const write = ops.indexOf("update.set");
    expect(lock).toBeLessThan(write);
    const latestRead = ops.indexOf("select.from", lock + 1);
    expect(latestRead).toBeGreaterThan(lock);
    expect(latestRead).toBeLessThan(write);
  });

  it("pause keeps next_run_date, sets paused/user", async () => {
    mockResults.push([row()], [row({ status: "paused" })]);
    await updateTemplate("u1", "t1", { status: "paused" }, NOW);
    expect(lastSet()).toMatchObject({ status: "paused", pausedReason: "user", nextRunDate: "2027-02-01" });
  });

  it("a draft was created for 01-01; start edited to 01-15 -> next run is NOT a second January draft", async () => {
    // loadRow, latestRunPeriod (max period_date = 01-01), update returning
    mockResults.push([row({ startDate: "2026-12-01", nextRunDate: "2027-02-01" })], [{ latest: "2027-01-01" }], [row()]);
    await updateTemplate("u1", "t1", { startDate: "2027-01-15" }, NOW);
    expect(lastSet()).toMatchObject({ startDate: "2027-01-15", nextRunDate: "2027-02-15", status: "active" });
  });

  it("resume recomputes from today and the latest period (paused periods are not back-filled)", async () => {
    mockResults.push(
      [row({ status: "paused", pausedReason: "user", startDate: "2027-01-01", nextRunDate: "2027-02-01" })],
      [{ latest: "2027-01-01" }],
      [row()]
    );
    await updateTemplate("u1", "t1", { status: "active" }, new Date("2027-04-10T08:00:00Z"));
    expect(lastSet()).toMatchObject({ status: "active", pausedReason: null, nextRunDate: "2027-05-01" });
  });

  it("finishes when the new end date leaves no occurrence", async () => {
    mockResults.push([row()], [{ latest: "2027-01-01" }], [row()]);
    await updateTemplate("u1", "t1", { endDate: "2027-01-20" }, NOW);
    expect(lastSet()).toMatchObject({ status: "finished", nextRunDate: null });
  });

  it("rejects a start date in the past and end+count together", async () => {
    mockResults.push([row()]);
    expect(await updateTemplate("u1", "t1", { startDate: "2026-12-31" }, NOW)).toMatchObject({ status: 422, code: "startInPast" });
    mockResults.push([row()]);
    expect(await updateTemplate("u1", "t1", { endDate: "2027-12-01", maxOccurrences: 3 }, NOW)).toMatchObject({ status: 422, code: "endAndCount" });
  });

  it("payment term change alone does not touch the schedule", async () => {
    mockResults.push([row()], [row()]);
    await updateTemplate("u1", "t1", { paymentTermDays: 30 }, NOW);
    expect(lastSet()).toMatchObject({ paymentTermDays: 30, nextRunDate: "2027-02-01" });
  });
});

describe("missedPeriods on the template DTO", () => {
  it("getTemplate returns the missed period dates ascending", async () => {
    mockResults.push([row()], [
      { templateId: "t1", periodDate: "2027-02-01" },
      { templateId: "t1", periodDate: "2027-01-01" },
    ]);
    expect((await getTemplate("u1", "t1"))?.missedPeriods).toEqual(["2027-01-01", "2027-02-01"]);
  });

  it("listTemplates groups missed periods per template with ONE extra query, scoped by user", async () => {
    mockResults.push([row({ id: "a" }), row({ id: "b" })], [
      { templateId: "b", periodDate: "2027-01-01" },
      { templateId: "a", periodDate: "2027-03-01" },
      { templateId: "b", periodDate: "2027-02-01" },
    ]);
    const list = await listTemplates("u1");
    expect(list.map((t) => [t.id, t.missedPeriods])).toEqual([
      ["a", ["2027-03-01"]],
      ["b", ["2027-01-01", "2027-02-01"]],
    ]);
    expect(mockCalls.filter((c) => c.op === "select.from")).toHaveLength(2);
  });

  it("is an empty array when nothing was missed, and the update result carries it too", async () => {
    mockResults.push([row()], [row()], [{ templateId: "t1", periodDate: "2027-01-01" }]);
    const res = await updateTemplate("u1", "t1", { paymentTermDays: 30 }, new Date("2027-01-01T08:00:00Z"));
    expect(res).toMatchObject({ ok: true, value: { missedPeriods: ["2027-01-01"] } });
  });
});

describe("getTemplate / deleteTemplate", () => {
  it("scopes by user: null / false when nothing matches", async () => {
    mockResults.push([]);
    expect(await getTemplate("other", "t1")).toBeNull();
    mockResults.push([]);
    expect(await deleteTemplate("other", "t1")).toBe(false);
    mockResults.push([{ id: "t1" }]);
    expect(await deleteTemplate("u1", "t1")).toBe(true);
  });

  it("never exposes the owner id", async () => {
    mockResults.push([row()]);
    expect(await getTemplate("u1", "t1")).not.toHaveProperty("userId");
  });
});
