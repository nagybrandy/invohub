const mockLimit = jest.fn();
jest.mock("@/db", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "from", "innerJoin", "where"]) chain[m] = () => chain;
  chain.limit = (...a: unknown[]) => mockLimit(...a);
  return { db: chain };
});

import { findConnectionByApiKeyId } from "@/lib/webshop/store";

const connection = {
  id: "c1", userId: "u1", status: "active", settings: {}, createdAt: new Date("2026-01-01T00:00:00Z"),
};

describe("findConnectionByApiKeyId", () => {
  beforeEach(() => mockLimit.mockReset());

  it("returns the connection for a webshop-scoped key", async () => {
    mockLimit.mockResolvedValue([{ connection, scopes: ["webshop:orders", "webshop:taxpayer"] }]);
    expect(await findConnectionByApiKeyId("k1")).toMatchObject({ id: "c1", userId: "u1" });
  });

  it("ignores NULL-scope (legacy full-access), empty and non-webshop-only keys", async () => {
    for (const scopes of [null, [], ["webshop:taxpayer"]]) {
      mockLimit.mockResolvedValue([{ connection, scopes }]);
      expect(await findConnectionByApiKeyId("k1")).toBeNull();
    }
  });

  it("returns null when nothing is bound", async () => {
    mockLimit.mockResolvedValue([]);
    expect(await findConnectionByApiKeyId("k1")).toBeNull();
  });
});
