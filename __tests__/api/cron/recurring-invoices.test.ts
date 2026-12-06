jest.mock("@/lib/monitoring/cron-alert", () => ({ alertCronFailures: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));
jest.mock("@/lib/recurring/store", () => ({ recurringStore: { tag: "store" } }));
jest.mock("@/lib/recurring/run", () => ({ runRecurringInvoices: jest.fn() }));

import { GET } from "@/app/api/cron/recurring-invoices+api";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";
import { runRecurringInvoices } from "@/lib/recurring/run";

const mockRun = runRecurringInvoices as jest.Mock;
const ORIGINAL_ENV = process.env;
const req = (headers?: Record<string, string>) => new Request("http://localhost/api/cron/recurring-invoices", { headers });
const RESULT = { processed: 2, created: 1, skipped: 0, failed: 1, truncated: false, failures: [{ id: "tpl-9", error: new Error("boom") }] };

beforeEach(() => {
  jest.clearAllMocks();
  mockRun.mockResolvedValue(RESULT);
  process.env = { ...ORIGINAL_ENV, CRON_SECRET: "s3cret" };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("GET /api/cron/recurring-invoices", () => {
  it("fails closed without CRON_SECRET", async () => {
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "" };
    expect((await GET(req({ authorization: "Bearer anything" }))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("401 without or with a wrong bearer", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req({ authorization: "Bearer wrong" }))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("200 with the counts only (no failures array), reports and alerts template ids", async () => {
    const res = await GET(req({ authorization: "Bearer s3cret" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ processed: 2, created: 1, skipped: 0, failed: 1, truncated: false });
    expect(reportError).toHaveBeenCalledWith(RESULT.failures[0].error, expect.objectContaining({ templateId: "tpl-9" }));
    expect(alertCronFailures).toHaveBeenCalledWith(
      expect.objectContaining({ cron: "recurring-invoices", total: 2, failures: [{ id: "tpl-9", error: RESULT.failures[0].error }] })
    );
  });

  it("rethrows (500, so Vercel retries) and reports when the run cannot happen", async () => {
    mockRun.mockRejectedValue(new Error("db down"));
    await expect(GET(req({ authorization: "Bearer s3cret" }))).rejects.toThrow("db down");
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), { source: "cron:recurring-invoices" });
  });

  it("a monitoring failure never changes the response", async () => {
    (alertCronFailures as jest.Mock).mockRejectedValueOnce(new Error("mail down"));
    expect((await GET(req({ authorization: "Bearer s3cret" }))).status).toBe(200);
  });

  it("is scheduled daily at 04:00 UTC in vercel.json", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crons = require("../../../vercel.json").crons as { path: string; schedule: string }[];
    expect(crons).toContainEqual({ path: "/api/cron/recurring-invoices", schedule: "0 4 * * *" });
  });
});
