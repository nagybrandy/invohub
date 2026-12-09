/** @jest-environment node */
jest.unmock("@/lib/analytics/track");
const mockInsertValues = jest.fn();
const mockSelectRows: unknown[][] = [];
jest.mock("@/db", () => ({
  db: {
    insert: () => ({ values: (v: unknown) => mockInsertValues(v) }),
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = () => chain;
      chain.limit = () => Promise.resolve(mockSelectRows.shift() ?? []);
      return chain;
    },
  },
}));
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));

import { track } from "@/lib/analytics/track";
import { reportError } from "@/lib/monitoring/report-error";

beforeEach(() => {
  jest.clearAllMocks();
  mockInsertValues.mockResolvedValue(undefined);
  mockSelectRows.length = 0;
});

describe("track", () => {
  it("writes one row with the validated props", async () => {
    mockSelectRows.push([{ optOut: null }]);
    await track("invoice_issued", { userId: "u1", platform: "web", entityId: "inv1" }, { source: "composer" });
    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    const row = mockInsertValues.mock.calls[0][0];
    expect(row).toMatchObject({
      name: "invoice_issued",
      userId: "u1",
      entityId: "inv1",
      platform: "web",
      props: { source: "composer" },
    });
    expect(typeof row.id).toBe("string");
  });

  it("drops the user id and entity id when the user objected (GDPR 21)", async () => {
    mockSelectRows.push([{ optOut: new Date("2026-12-01") }]);
    await track("login", { userId: "u1", entityId: "x" });
    const row = mockInsertValues.mock.calls[0][0];
    expect(row.userId).toBeNull();
    expect(row.entityId).toBeNull();
    expect(row.accountId).toBeNull();
    expect(row.actorId).toBeNull();
  });

  it("does not write invalid props and reports instead", async () => {
    await track("invoice_issued", { userId: "u1" }, { buyerName: "Kiss Péter" } as never);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((reportError as jest.Mock).mock.calls[0])).not.toContain("Kiss Péter");
  });

  it("never throws when the insert fails", async () => {
    mockSelectRows.push([{ optOut: null }]);
    mockInsertValues.mockRejectedValue(new Error("db down"));
    await expect(track("login", { userId: "u1" })).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("writes anonymous events without a user lookup", async () => {
    await track("page_view", { platform: "web" }, { page: "landing" });
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ userId: null, name: "page_view" });
  });
});
