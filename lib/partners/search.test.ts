/** @jest-environment node */
import { dedupeGroupsByTaxBase, searchPartners, type DirectoryRow, type PartnerSearchSources } from "@/lib/partners/search";
import { ALLOWED_HIT_KEYS } from "@/lib/partners/types";
import { verifyPickToken } from "@/lib/partners/pick-token";

const SECRET = "test-secret-not-a-real-one-0123456789";
const now = new Date("2026-12-05T10:00:00Z");

function row(over: Partial<DirectoryRow> & { name: string; taxNumberBase: string }): DirectoryRow {
  return {
    taxNumber: `${over.taxNumberBase}-2-41`,
    zipCode: "1051",
    city: "Budapest",
    address: "Október 6. utca 12.",
    country: "HU",
    incorporation: "ORGANIZATION",
    ...over,
  };
}

function makeSources(over: Partial<PartnerSearchSources> = {}) {
  const sources = {
    ownTaxBases: jest.fn(async () => new Set<string>()),
    directoryByName: jest.fn(async () => [] as DirectoryRow[]),
    registryByName: jest.fn(async () => []),
    nav: jest.fn(async () => null),
    ...over,
  } as unknown as PartnerSearchSources & { [K in keyof PartnerSearchSources]: jest.Mock };
  return sources;
}

async function run(query: string, sources: PartnerSearchSources, pickSecret: string | null = SECRET) {
  return searchPartners({ userId: "u1", query, company: null }, { sources, pickSecret: pickSecret ?? undefined, now });
}

describe("searchPartners — nothing without a real query (test 22)", () => {
  it.each(["", "  ", "a", "ab", "%%%", "___", " % _ "])("%j is too short and no source is called", async (q) => {
    const sources = makeSources();
    const res = await run(q, sources);
    expect(res).toEqual({ ok: false, error: "query_too_short" });
    expect(sources.ownTaxBases).not.toHaveBeenCalled();
    expect(sources.directoryByName).not.toHaveBeenCalled();
    expect(sources.registryByName).not.toHaveBeenCalled();
    expect(sources.nav).not.toHaveBeenCalled();
  });
});

describe("searchPartners — numeric queries (test 23)", () => {
  it("a numeric query shorter than 8 digits matches nothing, by prefix or otherwise", async () => {
    const sources = makeSources();
    const res = await run("1234567", sources);
    expect(res).toMatchObject({ ok: true, response: { groups: [], minChars: 3 } });
    expect(sources.nav).not.toHaveBeenCalled();
    expect(sources.directoryByName).not.toHaveBeenCalled();
  });

  it("a full 8-digit törzsszám goes to NAV only, not the name search", async () => {
    const sources = makeSources({
      nav: jest.fn(async () => ({ name: "Duna Kft.", taxNumber: "12345678-2-41", city: "Budapest", zipCode: "1051", address: "Fő utca 1.", country: "HU", incorporation: "ORGANIZATION" })),
    });
    const res = await run("12345678", sources);
    expect(sources.nav).toHaveBeenCalledWith("12345678");
    expect(sources.directoryByName).not.toHaveBeenCalled();
    expect(res.ok && res.response.groups.map((g) => g.source)).toEqual(["nav"]);
  });
});

describe("searchPartners — name search", () => {
  it("matches word prefixes only: 'ovács' does not find 'Kovács' (test 24)", async () => {
    const sources = makeSources({
      directoryByName: jest.fn(async () => [
        row({ name: "Kovács és Társa Kft.", taxNumberBase: "11111111" }),
        row({ name: "Nagy Kovács Bt.", taxNumberBase: "22222222" }),
      ]),
    });
    const miss = await run("ovács", sources);
    expect(miss).toMatchObject({ ok: true, response: { groups: [], minChars: 3 } });

    const hit = await run("kovács", sources);
    expect(hit.ok && hit.response.groups[0].hits.map((h) => h.name)).toEqual(["Kovács és Társa Kft.", "Nagy Kovács Bt."]);
  });

  it("ranks starts-with before word-prefix, ties by Hungarian collation", async () => {
    const sources = makeSources({
      directoryByName: jest.fn(async () => [
        row({ name: "Zöld Duna Kft.", taxNumberBase: "33333333" }),
        row({ name: "Duna Zrt.", taxNumberBase: "11111111" }),
        row({ name: "Dunakanyar Bt.", taxNumberBase: "22222222" }),
      ]),
    });
    const res = await run("duna", sources);
    expect(res.ok && res.response.groups[0].hits.map((h) => h.name)).toEqual([
      "Duna Zrt.",
      "Dunakanyar Bt.",
      "Zöld Duna Kft.",
    ]);
  });

  it("returns at most 5 hits per group and honours no pagination input (test 27)", async () => {
    const many = Array.from({ length: 12 }, (_, i) => row({ name: `Duna ${String(i).padStart(2, "0")} Kft.`, taxNumberBase: `1000000${i}`.slice(0, 8).padEnd(8, "0") }));
    const sources = makeSources({ directoryByName: jest.fn(async () => many) });
    const res = await searchPartners(
      { userId: "u1", query: "duna", company: null, ...({ page: 2, offset: 5, limit: 50 } as object) },
      { sources, pickSecret: SECRET, now }
    );
    expect(res.ok && res.response.groups[0].hits).toHaveLength(5);
    expect(res.ok && Object.keys(res.response).sort()).toEqual(["groups", "minChars"]);
  });

  it("drops directory rows that are not organisations, however the source filtered (test 31)", async () => {
    const sources = makeSources({
      directoryByName: jest.fn(async () => [
        row({ name: "Duna Kft.", taxNumberBase: "11111111" }),
        row({ name: "Duna Ede EV", taxNumberBase: "22222222", incorporation: "SELF_EMPLOYED" }),
        row({ name: "Duna Péter", taxNumberBase: "33333333", incorporation: "TAXABLE_PERSON" }),
        row({ name: "Duna Régi", taxNumberBase: "44444444", incorporation: null }),
      ]),
    });
    const res = await run("duna", sources);
    expect(res.ok && res.response.groups[0].hits.map((h) => h.name)).toEqual(["Duna Kft."]);
  });

  it("includes registry (OpenCorporates) hits in the directory group, without an adószám", async () => {
    const sources = makeSources({
      registryByName: jest.fn(async () => [
        { key: "oc:01-09-1", name: "Duna Zrt.", taxNumber: "", city: "Győr", zipCode: "9021", address: "Fő tér 1.", country: "HU" },
      ]),
    });
    const res = await run("duna", sources);
    const hit = res.ok ? res.response.groups[0].hits[0] : null;
    expect(res.ok && res.response.groups[0].source).toBe("directory");
    expect(hit).toMatchObject({ name: "Duna Zrt.", taxNumber: "" });
  });
});

describe("searchPartners — adószám lookup", () => {
  const navHit = (incorporation: string | undefined) => ({
    name: incorporation === "ORGANIZATION" ? "Duna Kft." : "Kiss Ede e.v.",
    taxNumber: "12345678-1-41",
    city: "Győr",
    zipCode: "9021",
    address: "Magán utca 5.",
    country: "HU",
    incorporation,
  });

  it("shows an organisation with its full address", async () => {
    const sources = makeSources({ nav: jest.fn(async () => navHit("ORGANIZATION")) });
    const res = await run("12345678-1-41", sources);
    const hit = res.ok ? res.response.groups[0].hits[0] : null;
    expect(hit).toMatchObject({ source: "nav", zipCode: "9021", address: "Magán utca 5.", city: "Győr" });
    expect(hit).not.toHaveProperty("addressHidden");
    expect(hit).not.toHaveProperty("pickToken");
  });

  it.each([["SELF_EMPLOYED"], ["TAXABLE_PERSON"], [undefined]])(
    "shows a non-organisation (%s) city-only with a pickToken, without zip or address (test 31)",
    async (incorporation) => {
      const sources = makeSources({ nav: jest.fn(async () => navHit(incorporation)) });
      const res = await run("12345678-1-41", sources);
      const hit = res.ok ? res.response.groups[0].hits[0] : null;
      expect(hit).toMatchObject({ source: "nav", city: "Győr", soleProprietor: true, addressHidden: true });
      expect(hit).not.toHaveProperty("zipCode");
      expect(hit).not.toHaveProperty("address");
      expect(JSON.stringify(res)).not.toContain("Magán utca");
      const token = hit!.pickToken!;
      expect(verifyPickToken(token, "u1", SECRET, now)).toEqual({
        ok: true,
        payload: { source: "nav", taxNumberBase: "12345678", viewerUserId: "u1" },
      });
    }
  );

  it("still hides the address when no pick-token secret is configured, just without a token", async () => {
    const sources = makeSources({ nav: jest.fn(async () => navHit("SELF_EMPLOYED")) });
    const res = await run("12345678-1-41", sources, null);
    const hit = res.ok ? res.response.groups[0].hits[0] : null;
    expect(hit).toMatchObject({ addressHidden: true });
    expect(hit).not.toHaveProperty("pickToken");
    expect(hit).not.toHaveProperty("address");
  });

  it("treats NAV's empty shell for an unknown number as a miss", async () => {
    const sources = makeSources({ nav: jest.fn(async () => ({ name: "", taxNumber: "12345678-1-41", country: "HU" })) });
    const res = await run("12345678-1-41", sources);
    expect(res).toMatchObject({ ok: true, response: { groups: [], minChars: 3 } });
  });
});

describe("searchPartners — dedupe (test 32)", () => {
  it("drops hits that are already the account's own partners", async () => {
    const sources = makeSources({
      ownTaxBases: jest.fn(async () => new Set(["11111111"])),
      directoryByName: jest.fn(async () => [
        row({ name: "Duna Kft.", taxNumberBase: "11111111" }),
        row({ name: "Duna Zrt.", taxNumberBase: "22222222" }),
      ]),
    });
    const res = await run("duna", sources);
    expect(res.ok && res.response.groups[0].hits.map((h) => h.name)).toEqual(["Duna Zrt."]);
    expect(sources.ownTaxBases).toHaveBeenCalledWith("u1");
  });

  it("dedupes by törzsszám with priority network > nav > directory, display order unchanged", () => {
    const hit = (source: "network" | "directory" | "nav", name: string, taxNumber: string) => ({ source, key: `${source}:${taxNumber}`, name, taxNumber, country: "HU" });
    const out = dedupeGroupsByTaxBase([
      { source: "network", hits: [hit("network", "A", "11111111-2-41")] },
      { source: "directory", hits: [hit("directory", "A dir", "11111111-2-41"), hit("directory", "B dir", "22222222-2-41"), hit("directory", "C dir", "33333333-2-41")] },
      { source: "nav", hits: [hit("nav", "B nav", "22222222-1-41")] },
    ]);
    expect(out.map((g) => [g.source, g.hits.map((h) => h.name)])).toEqual([
      ["network", ["A"]],
      ["directory", ["C dir"]],
      ["nav", ["B nav"]],
    ]);
  });

  it("keeps registry hits that have no adószám", () => {
    const hit = { source: "directory" as const, key: "oc:1", name: "Reg", taxNumber: "", country: "HU" };
    const out = dedupeGroupsByTaxBase([{ source: "directory", hits: [hit, { ...hit, key: "oc:2" }] }]);
    expect(out[0].hits).toHaveLength(2);
  });

  it("omits empty groups and keeps the fixed order directory then nav", async () => {
    const sources = makeSources({
      nav: jest.fn(async () => ({ name: "Duna Kft.", taxNumber: "12345678-2-41", city: "Budapest", zipCode: "1051", address: "x", country: "HU", incorporation: "ORGANIZATION" })),
    });
    const res = await run("12345678", sources);
    expect(res.ok && res.response.groups.map((g) => g.source)).toEqual(["nav"]);
  });
});

describe("searchPartners — response allow-list (test 25)", () => {
  it("serialises only the documented hit keys; extra columns on a row never leak", async () => {
    const leaky = {
      ...row({ name: "Duna Kft.", taxNumberBase: "11111111" }),
      email: "secret@example.com",
      invoiceEmailTo: "billing@example.com",
      bankAccount: "11111111-22222222-33333333",
      phone: "+36 30 000 0000",
      userId: "user-internal-id",
      navPassword: "hunter2",
      id: "row-id-123",
    } as DirectoryRow;
    const sources = makeSources({
      directoryByName: jest.fn(async () => [leaky]),
      nav: jest.fn(async () => ({ ...leaky, taxNumber: "11111111-2-41" })),
    });
    for (const q of ["duna", "11111111"]) {
      const res = await run(q, sources);
      const json = JSON.stringify(res);
      for (const secret of ["secret@example.com", "billing@example.com", "11111111-22222222", "+36 30", "user-internal-id", "hunter2", "row-id-123"]) {
        expect(json).not.toContain(secret);
      }
      if (res.ok) {
        for (const g of res.response.groups) {
          for (const h of g.hits) {
            for (const k of Object.keys(h)) expect(ALLOWED_HIT_KEYS).toContain(k);
          }
        }
      }
    }
  });
});
