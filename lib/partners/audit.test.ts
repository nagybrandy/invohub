/** @jest-environment node */
const mockInsertValues = jest.fn();
const mockUpdateSet = jest.fn();
const mockSelectRows: unknown[][] = [];
jest.mock("@/db", () => ({
  db: {
    insert: () => ({ values: (v: unknown) => mockInsertValues(v) }),
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = () => Promise.resolve(mockSelectRows.shift() ?? [{ n: 0 }]);
      return chain;
    },
    delete: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: "a" }, { id: "b" }, { id: "c" }]) }) }),
    update: () => ({ set: (v: unknown) => ({ where: () => { mockUpdateSet(v); return Promise.resolve(); } }) }),
  },
}));

import { partnerAuditWindowStats, setPartnerAuditCounts, recordPartnerAudit, AUDIT_RETENTION_DAYS, purgePartnerAudit } from "@/lib/partners/audit";

beforeEach(() => {
  mockInsertValues.mockReset();
  mockInsertValues.mockResolvedValue(undefined);
  mockSelectRows.length = 0;
});

describe("recordPartnerAudit", () => {
  it("writes a search row with the normalized query (truncated) and counts as JSON, and no IP / user agent", async () => {
    await recordPartnerAudit({
      viewerUserId: "u1",
      action: "search",
      query: "x".repeat(100),
      resultCounts: { directory: 2, nav: 1 },
    });
    const row = mockInsertValues.mock.calls[0][0];
    expect(row).toMatchObject({ viewerUserId: "u1", action: "search", resultCounts: '{"directory":2,"nav":1}' });
    expect(row.query).toHaveLength(64);
    expect(typeof row.id).toBe("string");
    expect(Object.keys(row).sort()).toEqual(
      ["action", "id", "query", "resultCounts", "source", "targetTaxBase", "viewerUserId"].sort()
    );
  });

  it("writes a resolve row with source + public törzsszám and no query", async () => {
    await recordPartnerAudit({ viewerUserId: "u1", action: "resolve", source: "nav", targetTaxBase: "12345678" });
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ action: "resolve", query: null, source: "nav", targetTaxBase: "12345678" });
  });

  it("propagates a failed write (no unaudited cross-account read)", async () => {
    mockInsertValues.mockRejectedValue(new Error("db down"));
    await expect(recordPartnerAudit({ viewerUserId: "u1", action: "search", query: "duna" })).rejects.toThrow("db down");
  });
});

describe("recordPartnerAudit id + counts", () => {
  it("returns the new row id, and the counts can be added afterwards", async () => {
    const id = await recordPartnerAudit({ viewerUserId: "u1", action: "search", query: "duna" });
    expect(id).toBe(mockInsertValues.mock.calls[0][0].id);
    await setPartnerAuditCounts(id, { directory: 2 });
    expect(mockUpdateSet).toHaveBeenCalledWith({ resultCounts: '{"directory":2}' });
  });
});

describe("partnerAuditWindowStats", () => {
  it("returns the count and the oldest row", async () => {
    mockSelectRows.push([{ n: 31, oldest: new Date("2026-12-05T10:00:00Z") }]);
    expect(await partnerAuditWindowStats("u1", "search", new Date())).toEqual({ count: 31, oldest: new Date("2026-12-05T10:00:00Z") });
  });
  it("is empty with no rows", async () => {
    mockSelectRows.push([{ n: 0, oldest: null }]);
    expect(await partnerAuditWindowStats("u1", "search", new Date())).toEqual({ count: 0, oldest: null });
  });
});

describe("purgePartnerAudit", () => {
  it("keeps 90 days and returns the deleted count", async () => {
    expect(AUDIT_RETENTION_DAYS).toBe(90);
    await expect(purgePartnerAudit(new Date("2026-12-05T00:00:00Z"))).resolves.toBe(3);
  });
});
