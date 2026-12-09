// Wiring of the owner failure summary into both Vercel cron routes.
const mockReturning = jest.fn();
jest.mock("@/db", () => ({
  db: {
    insert: jest.fn(() => ({
      values: () => ({ onConflictDoNothing: () => ({ returning: mockReturning }) }),
    })),
    delete: jest.fn(() => ({ where: jest.fn().mockResolvedValue(undefined) })),
  },
}));
jest.mock("@/db/schema", () => ({ opsAlert: { id: "id", cron: "cron", alertDay: "alertDay" } }));
jest.mock("@/lib/email/send", () => ({ sendEmail: jest.fn() }));
jest.mock("@/lib/api/session", () => ({
  jsonResponse: (body: unknown, status = 200) => Response.json(body, { status }),
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));
jest.mock("@/lib/partners/audit", () => ({ AUDIT_RETENTION_DAYS: 90, purgePartnerAudit: jest.fn().mockResolvedValue(0) }));
jest.mock("@/lib/reminders/process", () => ({ processPaymentReminders: jest.fn() }));
jest.mock("@/lib/nav-receipt/daily-report-run", () => ({ runDailyReceiptReports: jest.fn() }));
jest.mock("@/lib/monitoring/report-error", () => ({
  ...jest.requireActual("@/lib/monitoring/report-error"),
  reportError: jest.fn(),
}));

import { GET as navGet } from "@/app/api/cron/nav-receipt-report+api";
import { GET as remindersGet } from "@/app/api/reminders/run+api";
import { sendEmail } from "@/lib/email/send";
import { reportError } from "@/lib/monitoring/report-error";
import { runDailyReceiptReports } from "@/lib/nav-receipt/daily-report-run";
import { processPaymentReminders } from "@/lib/reminders/process";

const req = () => new Request("http://x/api", { headers: { authorization: "Bearer s3cret" } });

const navResult = (results: unknown[]) => ({
  ok: true,
  windowDays: 3,
  reportDates: [],
  companiesProcessed: 4,
  submitted: 0,
  failed: (results as { status: string }[]).filter((r) => r.status === "failed").length,
  skipped: 0,
  blocked: 0,
  truncated: false,
  results,
});
const navFailure = { companyId: "co-1", reportDate: "2026-12-05", status: "failed", error: "NAV timeout for 12345678-1-42" };

const remindersResult = (failures: { id: string; error: unknown }[]) => ({
  processed: 3,
  sent: 3 - failures.length,
  failed: failures.length,
  errors: failures.map((f) => String(f.error)),
  failures,
  usersTotal: 3,
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.CRON_SECRET = "s3cret";
  process.env.OPS_ALERT_EMAIL = "ops@example.test";
  mockReturning.mockResolvedValue([{ id: "m" }]);
  (sendEmail as jest.Mock).mockResolvedValue({ ok: true });
});
afterAll(() => {
  delete process.env.OPS_ALERT_EMAIL;
  delete process.env.CRON_SECRET;
});

describe.each([
  [
    "nav-receipt-report",
    () => navGet(req()),
    (failing: boolean) =>
      (runDailyReceiptReports as jest.Mock).mockResolvedValue(
        navResult(failing ? [navFailure, { companyId: "co-2", reportDate: "x", status: "submitted" }] : [])
      ),
    (body: any) => expect(body.failed).toBe(1),
  ],
  [
    "reminders",
    () => remindersGet(req()),
    (failing: boolean) =>
      (processPaymentReminders as jest.Mock).mockResolvedValue(
        remindersResult(failing ? [{ id: "user-9", error: new Error("SMTP refused to a@b.hu") }] : [])
      ),
    (body: any) => expect(body.failed).toBe(1),
  ],
])("%s cron alerting", (name, call, setup, assertBody) => {
  it("reports each failure and sends exactly one summary without PII", async () => {
    setup(true);
    const res = await call();
    expect(res.status).toBe(200);
    assertBody(await res.json());
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = (sendEmail as jest.Mock).mock.calls[0][0];
    expect(mail.to).toBe("ops@example.test");
    const body = `${mail.subject}\n${mail.text}`;
    expect(body).toContain(name);
    expect(body).toMatch(/co-1|user-9/);
    expect(body).not.toContain("a@b.hu");
  });

  it("does not e-mail when nothing failed", async () => {
    setup(false);
    const res = await call();
    expect(res.status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does not e-mail or throw when OPS_ALERT_EMAIL is unset", async () => {
    delete process.env.OPS_ALERT_EMAIL;
    setup(true);
    const res = await call();
    expect(res.status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps the response when the e-mail send throws", async () => {
    setup(true);
    const ok = await call();
    const expected = await ok.json();
    (sendEmail as jest.Mock).mockRejectedValue(new Error("smtp down"));
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expected);
  });

  it("does not send a second summary the same UTC day", async () => {
    setup(true);
    await call();
    mockReturning.mockResolvedValue([]); // marker already claimed
    await call();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("reminders response contract", () => {
  it("does not leak the internal failures/usersTotal fields", async () => {
    (processPaymentReminders as jest.Mock).mockResolvedValue(
      remindersResult([{ id: "user-9", error: new Error("x") }])
    );
    const body = await (await remindersGet(req())).json();
    expect(body).toEqual({ processed: 3, sent: 2, failed: 1, errors: ["Error: x"] });
  });
});
