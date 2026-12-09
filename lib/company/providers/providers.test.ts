/** @jest-environment node */
import { createMockCompanyDataProvider } from "@/lib/company/providers/mock";
import { resolveCompanyDataProvider } from "@/lib/company/providers";

describe("mock company-data provider", () => {
  it("pages deterministically through its fixtures with a cursor", async () => {
    const provider = createMockCompanyDataProvider({ pageSize: 2 });
    const first = await provider.fetchChanges({ since: null });
    expect(first.companies).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();
    const all = [...first.companies];
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await provider.fetchChanges({ since: null, cursor });
      all.push(...page.companies);
      cursor = page.nextCursor;
    }
    expect(all.length).toBeGreaterThanOrEqual(4);
    // The fixtures cover the cases the importer must handle.
    expect(all.some((c) => c.legalForm === "sole_proprietor")).toBe(true);
    expect(all.some((c) => c.status === "dissolved")).toBe(true);
  });

  it("returns only companies changed after `since`", async () => {
    const provider = createMockCompanyDataProvider();
    const page = await provider.fetchChanges({ since: new Date("2100-01-01T00:00:00Z") });
    expect(page.companies).toEqual([]);
  });
});

describe("resolveCompanyDataProvider", () => {
  it("is null when nothing is configured (no licensed provider until C4)", () => {
    expect(resolveCompanyDataProvider({})).toBeNull();
    expect(resolveCompanyDataProvider({ COMPANY_DATA_PROVIDER: "opten" })).toBeNull();
  });

  it("offers the mock provider outside production only, so fixtures never reach the live directory", () => {
    expect(resolveCompanyDataProvider({ COMPANY_DATA_PROVIDER: "mock" })?.id).toBe("mock");
    expect(resolveCompanyDataProvider({ COMPANY_DATA_PROVIDER: "mock", VERCEL_ENV: "preview" })?.id).toBe("mock");
    expect(resolveCompanyDataProvider({ COMPANY_DATA_PROVIDER: "mock", VERCEL_ENV: "production" })).toBeNull();
  });
});
