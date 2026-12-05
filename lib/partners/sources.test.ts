/** @jest-environment node */
const mockSelectRows: unknown[][] = [];
const mockWhere = jest.fn();
jest.mock("@/db", () => ({
  db: {
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = (...a: unknown[]) => {
        mockWhere(...a);
        return Promise.resolve(mockSelectRows.shift() ?? []);
      };
      return chain;
    },
  },
}));
const mockLookup = jest.fn();
jest.mock("@/lib/company/lookup-server", () => ({ lookupCompanyCached: (...a: unknown[]) => mockLookup(...a) }));
const mockDirSearch = jest.fn();
jest.mock("@/lib/company/directory", () => ({ searchDirectoryOrganisations: (...a: unknown[]) => mockDirSearch(...a) }));

import { createPartnerSearchSources } from "@/lib/partners/sources";

beforeEach(() => {
  jest.clearAllMocks();
  mockSelectRows.length = 0;
});

describe("createPartnerSearchSources", () => {
  it("ownTaxBases: the account's own partners' törzsszám, 8 digits, blanks skipped", async () => {
    mockSelectRows.push([
      { taxNumber: "12345678-2-41" },
      { taxNumber: "87654321" },
      { taxNumber: null },
      { taxNumber: "" },
      { taxNumber: "HU-abc" },
    ]);
    const sources = createPartnerSearchSources(null);
    expect(await sources.ownTaxBases("acct-1")).toEqual(new Set(["12345678", "87654321"]));
    expect(mockWhere).toHaveBeenCalledTimes(1);
  });

  it("nav goes through lookupCompanyCached with the requesting company", async () => {
    const company = { id: "c1", userId: "u1", navEnvironment: "demo" } as never;
    mockLookup.mockResolvedValue({ name: "Duna Kft.", taxNumber: "12345678-2-41", country: "HU" });
    const sources = createPartnerSearchSources(company);
    expect(await sources.nav("12345678")).toMatchObject({ name: "Duna Kft." });
    expect(mockLookup).toHaveBeenCalledWith("12345678", company);
  });

  it("directoryByName delegates to the organisations-only directory search", async () => {
    mockDirSearch.mockResolvedValue([]);
    await createPartnerSearchSources(null).directoryByName("duna");
    expect(mockDirSearch).toHaveBeenCalledWith("duna");
  });
});
