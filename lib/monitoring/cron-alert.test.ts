const mockReturning = jest.fn();
const mockOnConflict = jest.fn(() => ({ returning: mockReturning }));
const mockValues = jest.fn((_row?: unknown) => ({ onConflictDoNothing: mockOnConflict }));
const mockWhere = jest.fn();
jest.mock("@/db", () => ({
  db: { insert: jest.fn(() => ({ values: mockValues })), delete: jest.fn(() => ({ where: mockWhere })) },
}));
jest.mock("@/db/schema", () => ({ opsAlert: { id: "id", cron: "cron", alertDay: "alertDay" } }));
jest.mock("@/lib/email/send", () => ({ sendEmail: jest.fn() }));
jest.mock("@/lib/monitoring/report-error", () => ({ ...jest.requireActual("@/lib/monitoring/report-error"), reportError: jest.fn(), describeError: jest.requireActual("@/lib/monitoring/report-error").describeError }));

import { sendEmail } from "@/lib/email/send";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";

const now = new Date("2026-12-06T09:00:00Z");
const base = {
  cron: "reminders",
  now,
  total: 5,
  failures: [{ id: "company-1", error: "SMTP down for a@b.hu" }],
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.OPS_ALERT_EMAIL = "ops@example.test";
  mockReturning.mockResolvedValue([{ id: "x" }]);
  mockWhere.mockResolvedValue(undefined);
  (sendEmail as jest.Mock).mockResolvedValue({ ok: true });
});
afterAll(() => {
  delete process.env.OPS_ALERT_EMAIL;
});

describe("alertCronFailures", () => {
  it("sends one summary with cron, time, counts, ids and no PII", async () => {
    await alertCronFailures(base);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = (sendEmail as jest.Mock).mock.calls[0][0];
    expect(mail.to).toBe("ops@example.test");
    const body = `${mail.subject}\n${mail.text}`;
    expect(body).toContain("reminders");
    expect(body).toContain("2026-12-06T09:00:00.000Z");
    expect(body).toContain("1 / 5");
    expect(body).toContain("company-1");
    expect(body).not.toContain("a@b.hu");
  });

  it("does nothing without failures", async () => {
    await alertCronFailures({ ...base, failures: [] });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("skips and reports once when OPS_ALERT_EMAIL is unset", async () => {
    delete process.env.OPS_ALERT_EMAIL;
    await expect(alertCronFailures(base)).resolves.toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("dedupes: no mail when today's marker already exists", async () => {
    mockReturning.mockResolvedValue([]);
    await alertCronFailures(base);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ cron: "reminders", alertDay: "2026-12-06" }));
  });

  it("never throws when sending throws, and releases the marker", async () => {
    (sendEmail as jest.Mock).mockRejectedValue(new Error("smtp"));
    await expect(alertCronFailures(base)).resolves.toBeUndefined();
    expect(mockWhere).toHaveBeenCalled();
    expect(reportError).toHaveBeenCalled();
  });

  it("releases the marker when sendEmail returns ok:false", async () => {
    (sendEmail as jest.Mock).mockResolvedValue({ ok: false, error: "nope" });
    await expect(alertCronFailures(base)).resolves.toBeUndefined();
    expect(mockWhere).toHaveBeenCalled();
  });

  it("never throws when the db throws", async () => {
    mockReturning.mockRejectedValue(new Error("db"));
    await expect(alertCronFailures(base)).resolves.toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
