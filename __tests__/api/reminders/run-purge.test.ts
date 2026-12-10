/** @jest-environment node */
jest.mock("@/lib/monitoring/cron-alert", () => ({ alertCronFailures: jest.fn().mockResolvedValue(undefined) }));
const mockProcess = jest.fn();
jest.mock("@/lib/reminders/process", () => ({ processPaymentReminders: (...a: unknown[]) => mockProcess(...a) }));
const mockPurge = jest.fn();
const mockAnalytics = jest.fn();
jest.mock("@/lib/analytics/retention", () => ({ runAnalyticsRetention: (...a: unknown[]) => mockAnalytics(...a) }));
jest.mock("@/lib/partners/audit", () => ({ purgePartnerAudit: (...a: unknown[]) => mockPurge(...a) }));
const mockRequireSession = jest.fn();
jest.mock("@/lib/api/session", () => ({
  requireSession: (...a: unknown[]) => mockRequireSession(...a),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (d: unknown, s = 200) => Response.json(d, { status: s }),
}));

import { GET, POST } from "@/app/api/reminders/run+api";

const cronReq = (method: "GET" | "POST") =>
  new Request("http://localhost/api/reminders/run", { method, headers: { authorization: "Bearer cron-secret" } });

beforeEach(() => {
  jest.clearAllMocks();
  process.env.CRON_SECRET = "cron-secret";
  mockProcess.mockResolvedValue({ sent: 2 });
  mockPurge.mockResolvedValue(7);
  mockAnalytics.mockResolvedValue({ purged: 3 });
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("reminders cron also purges the partner-search audit (90-day retention)", () => {
  it("purges after the reminders work and logs the deleted count", async () => {
    const res = await GET(cronReq("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2 });
    expect(mockPurge).toHaveBeenCalledTimes(1);
    expect(mockProcess.mock.invocationCallOrder[0]).toBeLessThan(mockPurge.mock.invocationCallOrder[0]);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("7"));
  });

  it("a purge failure never fails the reminders run", async () => {
    mockPurge.mockRejectedValue(new Error("db down"));
    const res = await GET(cronReq("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2 });
    expect(console.error).toHaveBeenCalled();
  });

  it("does not purge when the reminders run itself failed", async () => {
    mockProcess.mockRejectedValue(new Error("boom"));
    expect((await GET(cronReq("GET"))).status).toBe(500);
    expect(mockPurge).not.toHaveBeenCalled();
  });

  it("a signed-in user's manual run (own reminders) does not purge", async () => {
    mockRequireSession.mockResolvedValue({ user: { id: "u1" } });
    await POST(new Request("http://localhost/api/reminders/run", { method: "POST" }));
    expect(mockPurge).not.toHaveBeenCalled();
  });
});

describe("reminders cron also runs analytics retention (12 months + daily rollup)", () => {
  it("runs once on the cron path", async () => {
    expect((await GET(cronReq("GET"))).status).toBe(200);
    expect(mockAnalytics).toHaveBeenCalledTimes(1);
  });

  it("an analytics failure never fails the run", async () => {
    mockAnalytics.mockResolvedValue({ error: "db down" });
    const res = await GET(cronReq("GET"));
    expect(res.status).toBe(200);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("analytics"));
  });

  it("a signed-in user's manual run does not touch analytics", async () => {
    mockRequireSession.mockResolvedValue({ user: { id: "u1" } });
    await POST(new Request("http://localhost/api/reminders/run", { method: "POST" }));
    expect(mockAnalytics).not.toHaveBeenCalled();
  });
});
