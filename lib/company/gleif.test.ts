import { buildGleifSearchUrl, parseGleifResults, resolveNameSearchProvider, searchGleif } from "@/lib/company/gleif";

const record = (entity: Record<string, unknown>, id = "LEI0000000000000001") => ({
  type: "lei-records",
  id,
  attributes: {
    lei: id,
    entity: {
      legalName: { name: "BONO-MEDICAL KFT", language: "hu" },
      legalAddress: { addressLines: ["Hangyás utca 22"], city: "Debrecen", country: "HU", postalCode: "4032" },
      registeredAt: { id: "RA000391" },
      registeredAs: "09-09-035558",
      category: "GENERAL",
      status: "ACTIVE",
      ...entity,
    },
  },
});

const PAYLOAD = {
  data: [
    record({}),
    // NAV-registered entity: GLEIF carries the adószám itself.
    record({ legalName: { name: "Kabala Bizalmi Vagyonkezelés" }, registeredAt: { id: "RA001117" }, registeredAs: "30913637-1-42" }, "LEI2"),
    record({ legalName: { name: "Megszűnt Kft." }, status: "INACTIVE" }, "LEI3"),
    record({ legalName: { name: "Minta Mihály" }, category: "SOLE_PROPRIETOR" }, "LEI4"),
    record({ legalName: { name: "Kovács Péter e.v." } }, "LEI5"),
    record({ legalName: { name: "Szabó Anna egyéni vállalkozó" } }, "LEI6"),
    record({ legalName: { name: "Külföldi GmbH" }, legalAddress: { country: "AT", city: "Wien" } }, "LEI7"),
    record({ legalName: { name: "" } }, "LEI8"),
  ],
};

describe("parseGleifResults", () => {
  it("maps active Hungarian organisations to name, address and cégjegyzékszám", () => {
    const out = parseGleifResults(PAYLOAD);
    expect(out[0]).toEqual({
      lei: "LEI0000000000000001",
      name: "BONO-MEDICAL KFT",
      taxNumber: "",
      registrationNumber: "09-09-035558",
      zipCode: "4032",
      city: "Debrecen",
      address: "Hangyás utca 22",
      country: "HU",
    });
  });

  it("uses registeredAs as the adószám only when it has the 8-1-2 form (never invents one)", () => {
    const out = parseGleifResults(PAYLOAD);
    expect(out[1]).toMatchObject({ taxNumber: "30913637-1-42", registrationNumber: undefined });
    expect(out[0].taxNumber).toBe("");
  });

  it("drops inactive entities, sole proprietors (category or name), foreign addresses and nameless rows", () => {
    expect(parseGleifResults(PAYLOAD).map((r) => r.name)).toEqual(["BONO-MEDICAL KFT", "Kabala Bizalmi Vagyonkezelés"]);
  });

  it("survives garbage", () => {
    expect(parseGleifResults(null)).toEqual([]);
    expect(parseGleifResults({ data: "x" })).toEqual([]);
    expect(parseGleifResults({ data: [null, { attributes: {} }] })).toEqual([]);
  });
});

describe("buildGleifSearchUrl", () => {
  it("full-text searches active HU entities, with no key", () => {
    const url = new URL(buildGleifSearchUrl("bono medical", 8));
    expect(url.origin + url.pathname).toBe("https://api.gleif.org/api/v1/lei-records");
    expect(url.searchParams.get("filter[fulltext]")).toBe("bono medical");
    expect(url.searchParams.get("filter[entity.legalAddress.country]")).toBe("HU");
    expect(url.searchParams.get("filter[entity.status]")).toBe("ACTIVE");
    expect(url.searchParams.get("page[size]")).toBe("8");
  });
});

describe("searchGleif", () => {
  it("parses a successful response", async () => {
    const fetcher = jest.fn().mockResolvedValue({ ok: true, json: async () => PAYLOAD });
    expect(await searchGleif("bono", { fetcher })).toHaveLength(2);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ headers: { Accept: "application/vnd.api+json" } });
  });

  it("treats failures and non-OK answers as no hits", async () => {
    expect(await searchGleif("bono", { fetcher: jest.fn().mockRejectedValue(new Error("down")) })).toEqual([]);
    expect(await searchGleif("bono", { fetcher: jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) }) })).toEqual([]);
  });
});

describe("resolveNameSearchProvider", () => {
  it("is off by default", () => {
    expect(resolveNameSearchProvider({})).toBeNull();
  });
  it("prefers a configured OpenCorporates token", () => {
    expect(resolveNameSearchProvider({ OPENCORPORATES_API_TOKEN: "t", COMPANY_NAME_SEARCH_PROVIDER: "gleif" })).toBe("opencorporates");
  });
  it("switches GLEIF on with COMPANY_NAME_SEARCH_PROVIDER=gleif", () => {
    expect(resolveNameSearchProvider({ COMPANY_NAME_SEARCH_PROVIDER: " GLEIF " })).toBe("gleif");
    expect(resolveNameSearchProvider({ COMPANY_NAME_SEARCH_PROVIDER: "other" })).toBeNull();
  });
});
