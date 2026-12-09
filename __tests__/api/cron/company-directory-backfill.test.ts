/** @jest-environment node */
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));
jest.mock("@/lib/company/backfill-server", () => ({ createBackfillDeps: jest.fn((credentials, cap) => ({ credentials, cap })) }));
jest.mock("@/lib/company/backfill", () => ({
  ...jest.requireActual("@/lib/company/backfill"),
  runDirectoryBackfill: jest.fn(),
}));
jest.mock("@/lib/nav/lookup-credentials", () => ({ resolveLookupCredentials: jest.fn() }));

import { GET } from "@/app/api/cron/company-directory-backfill+api";
import { runDirectoryBackfill } from "@/lib/company/backfill";
import { createBackfillDeps } from "@/lib/company/backfill-server";
import { resolveLookupCredentials } from "@/lib/nav/lookup-credentials";
import { reportError } from "@/lib/monitoring/report-error";

const mockRun = runDirectoryBackfill as jest.Mock;
const mockCreds = resolveLookupCredentials as jest.Mock;
const ORIGINAL_ENV = process.env;
const CREDS = { login: "x", environment: "test" };
const req = (headers?: Record<string, string>) => new Request("http://localhost/api/cron/company-directory-backfill", { headers });
const authed = () => req({ authorization: "Bearer s3cret" });

beforeEach(() => {
  jest.clearAllMocks();
  mockCreds.mockReturnValue(CREDS);
  mockRun.mockResolvedValue({ checked: 1, saved: 0, skipped: 0, failed: 0, dryRun: true, wouldSave: 1 });
  process.env = { ...ORIGINAL_ENV, CRON_SECRET: "s3cret", COMPANY_DIRECTORY_BACKFILL: "on", COMPANY_DIRECTORY_BACKFILL_DAILY_CAP: "40" };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("GET /api/cron/company-directory-backfill", () => {
  it("401 without the cron secret, and never runs", async () => {
    expect((await GET(req())).status).toBe(401);
    process.env = { ...process.env, CRON_SECRET: "" };
    expect((await GET(req({ authorization: "Bearer " }))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("does nothing until the owner turns it on", async () => {
    delete process.env.COMPANY_DIRECTORY_BACKFILL;
    const res = await GET(authed());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skipped: "disabled" });
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("does nothing without the platform NAV lookup account", async () => {
    mockCreds.mockReturnValue(null);
    expect(await (await GET(authed())).json()).toEqual({ skipped: "no_credentials" });
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("runs with the lookup account and the configured daily cap, returning the counts", async () => {
    const res = await GET(authed());
    expect(createBackfillDeps).toHaveBeenCalledWith(CREDS, 40);
    expect(mockRun).toHaveBeenCalledWith({ credentials: CREDS, cap: 40 });
    expect(await res.json()).toEqual({ checked: 1, saved: 0, skipped: 0, failed: 0, dryRun: true, wouldSave: 1 });
  });

  it("reports and rethrows when the run cannot happen (500, Vercel retries)", async () => {
    mockRun.mockRejectedValue(new Error("db down"));
    await expect(GET(authed())).rejects.toThrow("db down");
    expect(reportError).toHaveBeenCalled();
  });
});
