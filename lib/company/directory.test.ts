/** @jest-environment node */
const mockQ: { select: unknown[][]; insert: unknown[][] } = { select: [], insert: [] };
const mockCalls: { method: string; args: unknown[] }[] = [];

function mockChain(kind: "select" | "insert"): unknown {
  const proxy: unknown = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === "then") {
        const rows = mockQ[kind].shift() ?? [];
        return (resolve: (v: unknown) => void) => resolve(rows);
      }
      return (...args: unknown[]) => {
        mockCalls.push({ method: prop, args });
        return proxy;
      };
    },
  });
  return proxy;
}
jest.mock("@/db", () => ({ db: { select: () => mockChain("select"), insert: () => mockChain("insert") } }));

import { DIRECTORY_TTL_MS, isFresh, companyDirectory, searchDirectoryOrganisations } from "@/lib/company/directory";

describe("isFresh", () => {
  const now = new Date("2026-10-21T12:00:00Z");
  it("accepts a row fetched within the TTL", () => {
    expect(isFresh(new Date(now.getTime() - DIRECTORY_TTL_MS + 1000), now)).toBe(true);
  });
  it("rejects an older row", () => {
    expect(isFresh(new Date(now.getTime() - DIRECTORY_TTL_MS - 1000), now)).toBe(false);
  });
});

describe("companyDirectory", () => {
  beforeEach(() => {
    mockQ.select = [];
    mockQ.insert = [];
    mockCalls.length = 0;
  });

  it("returns null for a miss", async () => {
    mockQ.select = [[]];
    expect(await companyDirectory.get("12345678")).toBeNull();
  });

  it("maps a stored row to a lookup result with its freshness", async () => {
    const fetchedAt = new Date("2026-10-20T00:00:00Z");
    mockQ.select = [[{ taxNumberBase: "12345678", taxNumber: "12345678-2-41", name: "Duna Kft.", zipCode: "1051", city: "Budapest", address: "Október 6. utca 12.", country: "HU", fetchedAt }]];
    expect(await companyDirectory.get("12345678")).toEqual({
      result: { name: "Duna Kft.", taxNumber: "12345678-2-41", zipCode: "1051", city: "Budapest", address: "Október 6. utca 12.", country: "HU" },
      fetchedAt,
    });
  });

  it("upserts by törzsszám", async () => {
    await companyDirectory.save("12345678", { name: "Duna Kft.", taxNumber: "12345678-2-41", country: "HU", city: "Budapest" });
    const methods = mockCalls.map((c) => c.method);
    expect(methods).toEqual(expect.arrayContaining(["insert", "values", "onConflictDoUpdate"].filter((m) => m !== "insert")));
  });

  it("refuses to store a row without a name", async () => {
    await companyDirectory.save("12345678", { name: "", taxNumber: "12345678", country: "HU" });
    expect(mockCalls).toHaveLength(0);
  });

  it("round-trips the NAV incorporation type", async () => {
    mockQ.select = [[{ taxNumberBase: "12345678", taxNumber: "12345678-2-41", name: "Duna Kft.", country: "HU", incorporation: "ORGANIZATION", fetchedAt: new Date() }]];
    expect((await companyDirectory.get("12345678"))?.result.incorporation).toBe("ORGANIZATION");

    await companyDirectory.save("12345678", { name: "Duna Kft.", taxNumber: "12345678-2-41", country: "HU", incorporation: "SELF_EMPLOYED" });
    const values = mockCalls.find((c) => c.method === "values")!.args[0] as Record<string, unknown>;
    expect(values.incorporation).toBe("SELF_EMPLOYED");
  });

  it("stores an unknown incorporation as null", async () => {
    await companyDirectory.save("12345678", { name: "Duna Kft.", taxNumber: "12345678", country: "HU" });
    const values = mockCalls.find((c) => c.method === "values")!.args[0] as Record<string, unknown>;
    expect(values.incorporation).toBeNull();
  });
});

describe("searchDirectoryOrganisations", () => {
  beforeEach(() => {
    mockQ.select = [];
    mockCalls.length = 0;
  });

  it("never touches the database for a query shorter than 3 characters", async () => {
    expect(await searchDirectoryOrganisations("%%")).toEqual([]);
    expect(await searchDirectoryOrganisations("ab")).toEqual([]);
    expect(mockCalls).toHaveLength(0);
  });

  it("queries with a bounded limit and maps rows", async () => {
    mockQ.select = [[{ taxNumberBase: "12345678", taxNumber: "12345678-2-41", name: "Duna Kft.", zipCode: "1051", city: "Budapest", address: "Október 6. utca 12.", country: "HU", incorporation: "ORGANIZATION", fetchedAt: new Date() }]];
    const rows = await searchDirectoryOrganisations("duna");
    expect(rows).toEqual([
      { taxNumberBase: "12345678", taxNumber: "12345678-2-41", name: "Duna Kft.", zipCode: "1051", city: "Budapest", address: "Október 6. utca 12.", country: "HU", incorporation: "ORGANIZATION" },
    ]);
    const limit = mockCalls.find((c) => c.method === "limit");
    expect(limit && (limit.args[0] as number)).toBeLessThanOrEqual(50);
    expect(mockCalls.some((c) => c.method === "where")).toBe(true);
  });
});
