jest.mock("@/lib/monitoring/cron-alert", () => ({ alertCronFailures: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));
jest.mock("@/lib/billing/subscription-invoice", () => ({ runSubscriptionInvoiceJobs: jest.fn() }));

import { GET } from "@/app/api/cron/subscription-invoices+api";
import { runSubscriptionInvoiceJobs } from "@/lib/billing/subscription-invoice";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";

const mockRun = runSubscriptionInvoiceJobs as jest.Mock;
const ORIGINAL_ENV = process.env;
const req = (headers?: Record<string, string>) => new Request("http://localhost/api/cron/subscription-invoices", { headers });
const RESULT = { processed: 3, counts: { issued: 2, failed: 1 }, failures: [{ id: "job-9", error: new Error("issuerMismatch") }] };

beforeEach(() => {
  jest.clearAllMocks();
  mockRun.mockResolvedValue(RESULT);
  process.env = { ...ORIGINAL_ENV, CRON_SECRET: "s3cret" };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("GET /api/cron/subscription-invoices", () => {
  it("fails closed without CRON_SECRET or with a wrong bearer", async () => {
    expect((await GET(req({ authorization: "Bearer wrong" }))).status).toBe(401);
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "" };
    expect((await GET(req({ authorization: "Bearer anything" }))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("200 with counts; failures are reported and alerted", async () => {
    const res = await GET(req({ authorization: "Bearer s3cret" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ processed: 3, counts: { issued: 2, failed: 1 } });
    expect(reportError).toHaveBeenCalledWith(RESULT.failures[0].error, expect.objectContaining({ jobId: "job-9" }));
    expect(alertCronFailures).toHaveBeenCalledWith(expect.objectContaining({ cron: "subscription-invoices", total: 3 }));
  });

  it("is registered as a daily Vercel cron", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crons = require("../../../vercel.json").crons as { path: string; schedule: string }[];
    expect(crons).toContainEqual({ path: "/api/cron/subscription-invoices", schedule: "15 5 * * *" });
  });
});
