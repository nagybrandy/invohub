/** @jest-environment node */
import { runCompanyBulkImport, type BulkImportStore } from "@/lib/company/bulk-import";
import type { CompanyDataProvider, ProviderCompany } from "@/lib/company/providers/types";

const KFT: ProviderCompany = {
  taxNumber: "12345678-2-41",
  name: "Példa Kft.",
  zipCode: "1052",
  city: "Budapest",
  address: "Váci utca 1.",
  country: "HU",
  legalForm: "company",
  status: "active",
  changedAt: new Date("2026-12-01T00:00:00Z"),
};

function store(): BulkImportStore & { upserted: unknown[][]; removed: string[][] } {
  const upserted: unknown[][] = [];
  const removed: string[][] = [];
  return {
    upserted,
    removed,
    upsertOrganisations: jest.fn(async (rows) => {
      upserted.push(rows);
    }),
    removeOrganisations: jest.fn(async (bases) => {
      removed.push(bases);
    }),
  };
}

function provider(pages: ProviderCompany[][]): CompanyDataProvider & { fetchChanges: jest.Mock } {
  const fetchChanges = jest.fn(async ({ cursor }: { cursor?: string }) => {
    const i = cursor ? Number(cursor) : 0;
    return { companies: pages[i] ?? [], nextCursor: i + 1 < pages.length ? String(i + 1) : undefined };
  });
  return { id: "test", fetchChanges };
}

describe("runCompanyBulkImport", () => {
  it("upserts active companies as ORGANIZATION directory rows keyed by törzsszám", async () => {
    const s = store();
    const result = await runCompanyBulkImport({ provider: provider([[KFT]]), store: s, since: null });
    expect(s.upserted).toEqual([
      [
        {
          taxNumberBase: "12345678",
          taxNumber: "12345678-2-41",
          name: "Példa Kft.",
          zipCode: "1052",
          city: "Budapest",
          address: "Váci utca 1.",
          country: "HU",
          incorporation: "ORGANIZATION",
        },
      ],
    ]);
    expect(result).toEqual({ pages: 1, upserted: 1, removed: 0, skipped: 0 });
  });

  it("companies only: sole proprietors and rows without a valid adószám or name are skipped", async () => {
    const s = store();
    const rows: ProviderCompany[] = [
      { ...KFT, legalForm: "sole_proprietor", taxNumber: "11111111-1-11" },
      { ...KFT, taxNumber: "123" },
      { ...KFT, taxNumber: "22222222-2-22", name: " " },
    ];
    const result = await runCompanyBulkImport({ provider: provider([rows]), store: s, since: null });
    expect(s.upserted).toEqual([]);
    expect(result).toMatchObject({ upserted: 0, skipped: 3 });
  });

  it("removes dissolved / deleted companies from the directory", async () => {
    const s = store();
    const result = await runCompanyBulkImport({
      provider: provider([[{ ...KFT, status: "dissolved" }]]),
      store: s,
      since: null,
    });
    expect(s.removed).toEqual([["12345678"]]);
    expect(s.upserted).toEqual([]);
    expect(result).toMatchObject({ removed: 1, upserted: 0 });
  });

  it("collapses a company listed twice on one page (last entry wins)", async () => {
    const s = store();
    await runCompanyBulkImport({ provider: provider([[KFT, { ...KFT, name: "Példa Kft. (új név)" }]]), store: s, since: null });
    expect(s.upserted).toEqual([[expect.objectContaining({ taxNumberBase: "12345678", name: "Példa Kft. (új név)" })]]);
  });

  it("never touches a törzsszám on the opt-out list", async () => {
    const s = store();
    const result = await runCompanyBulkImport({
      provider: provider([[KFT]]),
      store: s,
      since: null,
      isExcluded: async (bases) => new Set(bases),
    });
    expect(s.upserted).toEqual([]);
    expect(result).toMatchObject({ skipped: 1 });
  });

  it("follows the cursor across pages, passing `since` through", async () => {
    const s = store();
    const p = provider([[KFT], [{ ...KFT, taxNumber: "87654321-2-13", name: "Másik Zrt." }]]);
    const since = new Date("2026-12-07T00:00:00Z");
    const result = await runCompanyBulkImport({ provider: p, store: s, since });
    expect(p.fetchChanges).toHaveBeenNthCalledWith(1, { since, cursor: undefined });
    expect(p.fetchChanges).toHaveBeenNthCalledWith(2, { since, cursor: "1" });
    expect(result).toMatchObject({ pages: 2, upserted: 2 });
  });

  it("stops at maxPages and hands back the cursor to resume from", async () => {
    const s = store();
    const result = await runCompanyBulkImport({ provider: provider([[KFT], [KFT], [KFT]]), store: s, since: null, maxPages: 2 });
    expect(result).toEqual({ pages: 2, upserted: 2, removed: 0, skipped: 0, nextCursor: "2" });
  });
});
