// lib/assistant/consent.ts
// Consent before any data reaches the external AI provider (App Store guideline
// 5.1.2(i): "disclose ... and obtain the user's permission before sharing personal data
// with third-party AI"). Stored per PERSON (the one who signs in), not per billing
// account: an accountant working in a client's account agrees for themselves.
// Wording shown to the user: lib/i18n/locales/*.ts → assistant.consent (NEEDS SIGN-OFF: privacy).
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";

type SessionLike = { user: { id: string }; scope?: { actorId?: string } };

export const AI_CONSENT_REQUIRED = "ai_consent_required";

export function aiConsentPersonId(session: SessionLike): string {
  return session.scope?.actorId ?? session.user.id;
}

export async function hasAiConsent(personId: string): Promise<boolean> {
  const rows = await db.select({ aiConsentAt: user.aiConsentAt }).from(user).where(eq(user.id, personId)).limit(1);
  return rows[0]?.aiConsentAt != null;
}

export async function setAiConsent(personId: string, agreed: boolean, now: Date = new Date()): Promise<void> {
  await db.update(user).set({ aiConsentAt: agreed ? now : null }).where(eq(user.id, personId));
}

export function aiConsentRequiredResponse(): Response {
  return Response.json(
    { error: "Agree to the AI assistant terms first.", code: AI_CONSENT_REQUIRED },
    { status: 403 },
  );
}
