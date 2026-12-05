/** @jest-environment node */
const mockInsertValues = jest.fn();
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
    delete: () => ({ where: () => Promise.resolve({ rowCount: 3 }) }),
  },
}));

import { countPartnerAudit, recordPartnerAudit, AUDIT_RETENTION_DAYS, purgePartnerAudit } from "@/lib/partners/audit";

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

describe("countPartnerAudit", () => {
  it("returns the count as a number", async () => {
    mockSelectRows.push([{ n: 31 }]);
    expect(await countPartnerAudit("u1", "search", new Date())).toBe(31);
  });
});

describe("purgePartnerAudit", () => {
  it("keeps 90 days", async () => {
    expect(AUDIT_RETENTION_DAYS).toBe(90);
    await expect(purgePartnerAudit(new Date("2026-12-05T00:00:00Z"))).resolves.toBeUndefined();
  });
});
