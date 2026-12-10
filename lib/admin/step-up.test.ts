/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));

import {
  ADMIN_CODE_MAX_ATTEMPTS,
  requireAdminWithStepUp,
  sendAdminCode,
  verifyAdminCode,
  isStepUpValid,
  type StepUpDeps,
  type StepUpRow,
} from "@/lib/admin/step-up";

const T0 = new Date("2026-12-09T08:00:00Z");
const min = (n: number) => new Date(T0.getTime() + n * 60_000);

function deps(now = T0, rows = new Map<string, StepUpRow>()) {
  const sent: { to: string; text: string }[] = [];
  const d: StepUpDeps & { rows: Map<string, StepUpRow>; sent: typeof sent } = {
    rows,
    sent,
    now: () => now,
    randomCode: () => "123456",
    send: async (to, text) => {
      sent.push({ to, text });
      return true;
    },
    store: {
      get: async (sessionId) => rows.get(sessionId) ?? null,
      put: async (row) => {
        rows.set(row.sessionId, { ...row });
      },
    },
  };
  return d;
}

const who = { userId: "admin-1", sessionId: "sess-1", email: "admin@example.test" };

describe("admin step-up (e-mail code)", () => {
  it("sends a 6-digit code to the admin's own login e-mail and stores only a hash", async () => {
    const d = deps();
    expect(await sendAdminCode(who, d)).toEqual({ ok: true });
    expect(d.sent).toHaveLength(1);
    expect(d.sent[0].to).toBe("admin@example.test");
    expect(d.sent[0].text).toContain("123456");
    const row = d.rows.get("sess-1")!;
    expect(row.codeHash).toBeTruthy();
    expect(row.codeHash).not.toContain("123456");
  });

  it("refuses to resend within 60 seconds", async () => {
    const d = deps();
    await sendAdminCode(who, d);
    expect(await sendAdminCode(who, d)).toEqual({ ok: false, reason: "too_soon" });
    const later = deps(min(2), d.rows);
    expect(await sendAdminCode(who, later)).toEqual({ ok: true });
  });

  it("verifies the right code once, for 12 hours, on that session only", async () => {
    const d = deps();
    await sendAdminCode(who, d);
    expect(await verifyAdminCode("sess-1", "admin-1", "123456", deps(min(1), d.rows))).toEqual({ ok: true });
    expect(await isStepUpValid("sess-1", "admin-1", deps(min(60 * 11), d.rows))).toBe(true);
    expect(await isStepUpValid("sess-1", "admin-1", deps(min(60 * 12 + 1), d.rows))).toBe(false);
    expect(await isStepUpValid("sess-2", "admin-1", deps(min(1), d.rows))).toBe(false);
    // the code is single-use
    expect(await verifyAdminCode("sess-1", "admin-1", "123456", deps(min(2), d.rows))).toEqual({ ok: false, reason: "no_code" });
  });

  it("does not accept the session of another user", async () => {
    const d = deps();
    await sendAdminCode(who, d);
    expect(await verifyAdminCode("sess-1", "other", "123456", d)).toEqual({ ok: false, reason: "no_code" });
  });

  it("rejects a wrong code, an expired code, and locks after too many attempts", async () => {
    const d = deps();
    await sendAdminCode(who, d);
    expect(await verifyAdminCode("sess-1", "admin-1", "000000", d)).toEqual({ ok: false, reason: "wrong_code" });
    expect(await verifyAdminCode("sess-1", "admin-1", "123456", deps(min(11), d.rows))).toEqual({ ok: false, reason: "expired" });

    const e = deps();
    await sendAdminCode(who, e);
    for (let i = 0; i < ADMIN_CODE_MAX_ATTEMPTS; i++) await verifyAdminCode("sess-1", "admin-1", "000000", e);
    expect(await verifyAdminCode("sess-1", "admin-1", "123456", e)).toEqual({ ok: false, reason: "too_many_attempts" });
  });

  it("reports a failed e-mail send", async () => {
    const d = deps();
    d.send = async () => false;
    expect(await sendAdminCode(who, d)).toEqual({ ok: false, reason: "send_failed" });
  });
});

describe("requireAdminWithStepUp", () => {
  it("403 for a non-admin, regardless of step-up", async () => {
    const res = await requireAdminWithStepUp({ user: { id: "u", role: "entrepreneur" }, session: { id: "s" } }, deps());
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: "Admin access required." });
  });

  it("403 admin_2fa_required for an admin without a verified code", async () => {
    const res = await requireAdminWithStepUp({ user: { id: "admin-1", role: "admin" }, session: { id: "sess-1" } }, deps());
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({ code: "admin_2fa_required" });
  });

  it("passes an admin whose session verified a code", async () => {
    const d = deps();
    await sendAdminCode(who, d);
    await verifyAdminCode("sess-1", "admin-1", "123456", d);
    expect(await requireAdminWithStepUp({ user: { id: "admin-1", role: "admin" }, session: { id: "sess-1" } }, d)).toBeNull();
  });
});
