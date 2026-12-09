// lib/admin/step-up.ts
// Mandatory second factor for the admin area (owner decision 2026-12-09,
// plan docs/plans/2026-12-09-analytics-and-admin-activity.md §7): a platform
// admin must confirm a 6-digit code e-mailed to their own login address
// before any /api/admin route answers. The proof is bound to the Better Auth
// session (another device / a new login asks again) and lasts 12 hours.
// Only a hash of the code is stored; codes are single-use, expire in 10
// minutes, can be resent after 60 s, and lock after 5 wrong tries.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { adminStepUp } from "@/db/schema";
import { requireAdminAccess, type AuthSession } from "@/lib/api/permissions";
import { sendEmail } from "@/lib/email/send";

export const ADMIN_CODE_TTL_MS = 10 * 60_000;
export const ADMIN_CODE_RESEND_MS = 60_000;
export const ADMIN_CODE_MAX_ATTEMPTS = 5;
export const ADMIN_STEP_UP_TTL_MS = 12 * 60 * 60_000;

export type StepUpRow = {
  sessionId: string;
  userId: string;
  codeHash: string | null;
  codeSentAt: Date | null;
  codeExpiresAt: Date | null;
  attempts: number;
  verifiedUntil: Date | null;
};

export type StepUpDeps = {
  store: { get(sessionId: string): Promise<StepUpRow | null>; put(row: StepUpRow): Promise<void> };
  send(to: string, text: string): Promise<boolean>;
  now(): Date;
  randomCode(): string;
};

const dbStore: StepUpDeps["store"] = {
  async get(sessionId) {
    const [row] = await db.select().from(adminStepUp).where(eq(adminStepUp.sessionId, sessionId)).limit(1);
    return (row as StepUpRow | undefined) ?? null;
  },
  async put(row) {
    const { sessionId, ...rest } = row;
    await db
      .insert(adminStepUp)
      .values({ sessionId, ...rest })
      .onConflictDoUpdate({ target: adminStepUp.sessionId, set: rest });
  },
};

export const defaultStepUpDeps: StepUpDeps = {
  store: dbStore,
  now: () => new Date(),
  randomCode: () => String(randomInt(0, 1_000_000)).padStart(6, "0"),
  async send(to, text) {
    const html = text
      .split("\n\n")
      .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`)
      .join("");
    const r = await sendEmail({ to, subject: "InvoHub admin belépési kód", text, html });
    return r.ok;
  },
};

function hashCode(sessionId: string, code: string): string {
  return createHash("sha256").update(`${sessionId}:${code}`).digest("hex");
}

export async function sendAdminCode(
  who: { userId: string; sessionId: string; email: string },
  deps: StepUpDeps = defaultStepUpDeps,
): Promise<{ ok: true } | { ok: false; reason: "too_soon" | "send_failed" }> {
  const now = deps.now();
  const existing = await deps.store.get(who.sessionId);
  const mine = existing?.userId === who.userId ? existing : null;
  if (mine?.codeSentAt && now.getTime() - mine.codeSentAt.getTime() < ADMIN_CODE_RESEND_MS) {
    return { ok: false, reason: "too_soon" };
  }
  const code = deps.randomCode();
  await deps.store.put({
    sessionId: who.sessionId,
    userId: who.userId,
    codeHash: hashCode(who.sessionId, code),
    codeSentAt: now,
    codeExpiresAt: new Date(now.getTime() + ADMIN_CODE_TTL_MS),
    attempts: 0,
    verifiedUntil: mine?.verifiedUntil ?? null,
  });
  const text = [
    `Az InvoHub admin felület belépési kódja: ${code}`,
    "A kód 10 percig érvényes, és csak ebben a bejelentkezésben használható.",
    "Ha nem te kérted, azonnal változtasd meg a jelszavad.",
  ].join("\n\n");
  return (await deps.send(who.email, text)) ? { ok: true } : { ok: false, reason: "send_failed" };
}

export async function verifyAdminCode(
  sessionId: string,
  userId: string,
  code: string,
  deps: StepUpDeps = defaultStepUpDeps,
): Promise<{ ok: true } | { ok: false; reason: "no_code" | "expired" | "too_many_attempts" | "wrong_code" }> {
  const now = deps.now();
  const row = await deps.store.get(sessionId);
  if (!row || row.userId !== userId || !row.codeHash || !row.codeExpiresAt) return { ok: false, reason: "no_code" };
  if (row.attempts >= ADMIN_CODE_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };
  if (now.getTime() > row.codeExpiresAt.getTime()) return { ok: false, reason: "expired" };

  const expected = Buffer.from(row.codeHash, "hex");
  const given = Buffer.from(hashCode(sessionId, String(code).trim()), "hex");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await deps.store.put({ ...row, attempts: row.attempts + 1 });
    return { ok: false, reason: "wrong_code" };
  }
  await deps.store.put({
    ...row,
    codeHash: null,
    codeExpiresAt: null,
    attempts: 0,
    verifiedUntil: new Date(now.getTime() + ADMIN_STEP_UP_TTL_MS),
  });
  return { ok: true };
}

export async function isStepUpValid(
  sessionId: string,
  userId: string,
  deps: StepUpDeps = defaultStepUpDeps,
): Promise<boolean> {
  const row = await deps.store.get(sessionId);
  return Boolean(row && row.userId === userId && row.verifiedUntil && row.verifiedUntil.getTime() > deps.now().getTime());
}

export type AdminSession = AuthSession & { session?: { id: string } | null };

/** Role check + second factor. Use in every /api/admin route except the step-up routes themselves. */
export async function requireAdminWithStepUp(
  session: AdminSession,
  deps: StepUpDeps = defaultStepUpDeps,
): Promise<Response | null> {
  const denied = requireAdminAccess(session);
  if (denied) return denied;
  const sessionId = session.session?.id;
  if (sessionId && (await isStepUpValid(sessionId, session.user.id, deps))) return null;
  return Response.json({ error: "Admin verification code required.", code: "admin_2fa_required" }, { status: 403 });
}

