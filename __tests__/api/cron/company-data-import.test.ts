/** @jest-environment node */
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));
jest.mock("@/lib/company/bulk-import-server", () => ({ bulkImportStore: { tag: "store" } }));
jest.mock("@/lib/company/bulk-import", () => ({ runCompanyBulkImport: jest.fn() }));
jest.mock("@/lib/company/providers", () => ({ resolveCompanyDataProvider: jest.fn() }));
jest.mock("@/lib/company/exclusions", () => ({ excludedBases: jest.fn() }));

import { GET } from "@/app/api/cron/company-data-import+api";
import { runCompanyBulkImport } from "@/lib/company/bulk-import";
import { excludedBases } from "@/lib/company/exclusions";
import { resolveCompanyDataProvider } from "@/lib/company/providers";
import { reportError } from "@/lib/monitoring/report-error";

const mockRun = runCompanyBulkImport as jest.Mock;
const mockProvider = resolveCompanyDataProvider as jest.Mock;
const ORIGINAL_ENV = process.env;
const PROVIDER = { id: "mock" };
const req = (query = "", auth = "Bearer s3cret") =>
  new Request(`http://localhost/api/cron/company-data-import${query}`, { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  jest.clearAllMocks();
  mockProvider.mockReturnValue(PROVIDER);
  mockRun.mockResolvedValue({ pages: 1, upserted: 3, removed: 1, skipped: 1 });
  process.env = { ...ORIGINAL_ENV, CRON_SECRET: "s3cret" };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("GET /api/cron/company-data-import", () => {
  it("401 without the cron secret", async () => {
    expect((await GET(req("", ""))).status).toBe(401);
    expect((await GET(req("", "Bearer nope"))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("skips while no provider is configured", async () => {
    mockProvider.mockReturnValue(null);
    expect(await (await GET(req())).json()).toEqual({ skipped: "no_provider" });
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("nightly run: changes of the last 48 hours (overlapping windows, idempotent upserts)", async () => {
    const before = Date.now();
    const res = await GET(req());
    const { since } = mockRun.mock.calls[0][0];
    expect(since).toBeInstanceOf(Date);
    expect(before - since.getTime()).toBeGreaterThanOrEqual(48 * 3600 * 1000 - 1000);
    expect(before - since.getTime()).toBeLessThanOrEqual(48 * 3600 * 1000 + 1000);
    expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({ provider: PROVIDER, store: { tag: "store" }, cursor: undefined, isExcluded: excludedBases }));
    expect(await res.json()).toEqual({ provider: "mock", pages: 1, upserted: 3, removed: 1, skipped: 1 });
  });

  it("?full=1 loads the whole data set and ?cursor= resumes it", async () => {
    await GET(req("?full=1&cursor=40"));
    expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({ since: null, cursor: "40" }));
  });

  it("reports and rethrows a failed run", async () => {
    mockRun.mockRejectedValue(new Error("provider down"));
    await expect(GET(req())).rejects.toThrow("provider down");
    expect(reportError).toHaveBeenCalled();
  });
});
