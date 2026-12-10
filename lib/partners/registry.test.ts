/** @jest-environment node */
import { looksLikeTaxNumber } from "@/lib/partners/query";
import { parseOpenCorporatesResults, searchRegistryByName } from "@/lib/partners/registry";

describe("looksLikeTaxNumber", () => {
  it.each(["12345678", "12345678-1", "12345678-1-23", "12345678123", " 12345678-2-41 "])("accepts %s", (v) => {
    expect(looksLikeTaxNumber(v)).toBe(true);
  });
  it.each(["", "Tech Kft", "1234567", "12345678-1-2", "abc12345678", "123456789012"])("rejects %s", (v) => {
    expect(looksLikeTaxNumber(v)).toBe(false);
  });
});

const OC_PAYLOAD = {
  results: {
    companies: [
      {
        company: {
          name: "TELEKOM MAGYARORSZÁG ZRT.",
          company_number: "01-10-041928",
          inactive: false,
          registered_address: { street_address: "Könyves Kálmán körút 36.", locality: "Budapest", postal_code: "1097" },
        },
      },
      { company: { name: "MEGSZŰNT KFT.", company_number: "01-09-000001", inactive: true } },
      { company: { name: "CÍM NÉLKÜL BT.", company_number: "02-06-000002", registered_address_in_full: "7621 Pécs, Fő u. 1." } },
    ],
  },
};

describe("parseOpenCorporatesResults", () => {
  it("maps active companies to name + address with a stable key, never inventing an adószám", () => {
    const out = parseOpenCorporatesResults(OC_PAYLOAD);
    expect(out.map((r) => r.name)).toEqual(["TELEKOM MAGYARORSZÁG ZRT.", "CÍM NÉLKÜL BT."]);
    expect(out[0]).toMatchObject({ key: "registry:01-10-041928", zipCode: "1097", city: "Budapest", taxNumber: "" });
    expect(out[1].address).toBe("7621 Pécs, Fő u. 1.");
  });
  it("survives garbage", () => {
    expect(parseOpenCorporatesResults(null)).toEqual([]);
    expect(parseOpenCorporatesResults({ results: {} })).toEqual([]);
  });
});

describe("searchRegistryByName", () => {
  it("without a provider token returns nothing and does not fetch", async () => {
    const fetcher = jest.fn();
    expect(await searchRegistryByName("telekom", { env: {}, fetcher })).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("with a token it queries OpenCorporates for jurisdiction hu and parses the hits", async () => {
    const fetcher = jest.fn().mockResolvedValue({ ok: true, json: async () => OC_PAYLOAD });
    const res = await searchRegistryByName("telekom", { env: { OPENCORPORATES_API_TOKEN: "tok" }, fetcher });
    expect(fetcher.mock.calls[0][0]).toContain("jurisdiction_code=hu");
    expect(fetcher.mock.calls[0][0]).toContain("q=telekom");
    expect(res).toHaveLength(2);
  });

  it("swallows provider failures as 'no hits'", async () => {
    const fetcher = jest.fn().mockRejectedValue(new Error("down"));
    expect(await searchRegistryByName("telekom", { env: { OPENCORPORATES_API_TOKEN: "t" }, fetcher })).toEqual([]);
    const notOk = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) });
    expect(await searchRegistryByName("telekom", { env: { OPENCORPORATES_API_TOKEN: "t" }, fetcher: notOk })).toEqual([]);
  });

  it("with COMPANY_NAME_SEARCH_PROVIDER=gleif it searches GLEIF and returns registry rows without an adószám", async () => {
    const payload = {
      data: [
        {
          id: "L1",
          attributes: {
            lei: "L1",
            entity: {
              legalName: { name: "BONO-MEDICAL KFT" },
              legalAddress: { addressLines: ["Hangyás utca 22"], city: "Debrecen", country: "HU", postalCode: "4032" },
              registeredAs: "09-09-035558",
              category: "GENERAL",
              status: "ACTIVE",
            },
          },
        },
      ],
    };
    const fetcher = jest.fn().mockResolvedValue({ ok: true, json: async () => payload });
    const res = await searchRegistryByName("bono", { env: { COMPANY_NAME_SEARCH_PROVIDER: "gleif" }, fetcher });
    expect(fetcher.mock.calls[0][0]).toContain("https://api.gleif.org/");
    expect(res).toEqual([
      { key: "registry:gleif:L1", name: "BONO-MEDICAL KFT", taxNumber: "", zipCode: "4032", city: "Debrecen", address: "Hangyás utca 22", country: "HU" },
    ]);
  });
});
