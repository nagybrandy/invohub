// lib/auth-terms.ts
// ÁSZF acceptance at signup. The signup form sends `termsAcceptedAt` once the
// person ticks "I register as a business and accept the ÁSZF"; the server
// refuses a signup without it and stores its own clock, never the client's.
// Kept free of `better-auth` imports so it is unit-testable (see lib/auth.ts).

export const TERMS_NOT_ACCEPTED = "TERMS_NOT_ACCEPTED";

type Row = Record<string, unknown>;

function isAccepted(value: unknown): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string" && value) return !Number.isNaN(new Date(value).getTime());
  return value === true;
}

export function acceptTermsOnSignup<T extends Row>(
  user: T,
  now: Date = new Date(),
): { ok: true; data: T & { termsAcceptedAt: Date } } | { ok: false; code: typeof TERMS_NOT_ACCEPTED } {
  if (!isAccepted(user.termsAcceptedAt)) return { ok: false, code: TERMS_NOT_ACCEPTED };
  return { ok: true, data: { ...user, termsAcceptedAt: now } };
}

/** The acceptance time is written once, at signup; self-service updates cannot change it. */
export function stripTermsFromUpdate<T extends Row>(update: T): Omit<T, "termsAcceptedAt"> {
  const { termsAcceptedAt: _ignored, ...rest } = update;
  return rest;
}
