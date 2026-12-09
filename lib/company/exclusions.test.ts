/** @jest-environment node */
const mockQ: { select: unknown[][] } = { select: [] };
const mockCalls: { op: string; method: string; args: unknown[] }[] = [];

function mockChain(op: string): unknown {
  const proxy: unknown = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === "then") {
        const rows = op === "select" ? mockQ.select.shift() ?? [] : [];
        return (resolve: (v: unknown) => void) => resolve(rows);
      }
      return (...args: unknown[]) => {
        mockCalls.push({ op, method: prop, args });
        return proxy;
      };
    },
  });
  return proxy;
}
jest.mock("@/db", () => ({
  db: {
    select: () => mockChain("select"),
    insert: () => mockChain("insert"),
    delete: () => mockChain("delete"),
  },
}));

import { companyDirectory } from "@/lib/company/directory";
import { excludeFromDirectory, excludedBases, includeInDirectory, taxBaseOf } from "@/lib/company/exclusions";

beforeEach(() => {
  mockQ.select = [];
  mockCalls.length = 0;
});

describe("taxBaseOf", () => {
  it("accepts a törzsszám or a full adószám, nothing else", () => {
    expect(taxBaseOf("12345678")).toBe("12345678");
    expect(taxBaseOf("12345678-2-41")).toBe("12345678");
    expect(taxBaseOf("1234567")).toBeNull();
    expect(taxBaseOf("8123456789")).toBeNull(); // 10-digit adóazonosító jel
  });
});

describe("excludeFromDirectory", () => {
  it("records the exclusion and deletes the cached row at once", async () => {
    expect(await excludeFromDirectory("12345678-2-41", "admin-1")).toBe("12345678");
    const ops = mockCalls.map((c) => `${c.op}.${c.method}`);
    expect(ops).toEqual(expect.arrayContaining(["insert.values", "insert.onConflictDoNothing", "delete.where"]));
    const values = mockCalls.find((c) => c.op === "insert" && c.method === "values")!.args[0] as Record<string, unknown>;
    expect(values).toMatchObject({ taxNumberBase: "12345678", createdBy: "admin-1" });
  });

  it("refuses something that is not an adószám", async () => {
    expect(await excludeFromDirectory("abc")).toBeNull();
    expect(mockCalls).toHaveLength(0);
  });
});

describe("includeInDirectory", () => {
  it("removes the exclusion", async () => {
    expect(await includeInDirectory("12345678")).toBe("12345678");
    expect(mockCalls.some((c) => c.op === "delete")).toBe(true);
  });
});

describe("excludedBases", () => {
  it("returns the excluded subset with one query, none for an empty list", async () => {
    expect(await excludedBases([])).toEqual(new Set());
    expect(mockCalls).toHaveLength(0);
    mockQ.select = [[{ taxNumberBase: "22222222" }]];
    expect(await excludedBases(["11111111", "22222222"])).toEqual(new Set(["22222222"]));
  });
});

describe("companyDirectory.save honours the opt-out list", () => {
  it("does not write an excluded törzsszám", async () => {
    mockQ.select = [[{ taxNumberBase: "12345678" }]];
    await companyDirectory.save("12345678", { name: "Duna Kft.", taxNumber: "12345678-2-41", country: "HU" });
    expect(mockCalls.some((c) => c.op === "insert")).toBe(false);
  });

  it("writes when not excluded", async () => {
    mockQ.select = [[]];
    await companyDirectory.save("12345678", { name: "Duna Kft.", taxNumber: "12345678-2-41", country: "HU" });
    expect(mockCalls.some((c) => c.op === "insert" && c.method === "onConflictDoUpdate")).toBe(true);
  });
});
