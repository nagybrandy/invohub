// lib/partners/pick-token.ts
// HMAC-signed, short-lived token that lets a viewer fetch the full address of
// a city-only search hit (spec 2026-12-05 §4.2). Bound to the viewer, carries
// no database id. The secret comes from PARTNER_PICK_TOKEN_SECRET; without it
// nothing is signed or accepted (fail closed).
import { createHmac, timingSafeEqual } from "crypto";

export const PICK_TOKEN_TTL_MS = 10 * 60 * 1000;

export type PickSource = "network" | "directory" | "nav";
export type PickTokenPayload = { source: PickSource; taxNumberBase: string; viewerUserId: string };

export type PickTokenVerdict =
  | { ok: true; payload: PickTokenPayload }
  | { ok: false; reason: "no_secret" | "malformed" | "bad_signature" | "expired" | "viewer_mismatch" };

export const MIN_SECRET_LENGTH = 32;

/** A secret shorter than 32 characters counts as missing (fail closed). */
export function usableSecret(secret: string | undefined): string | undefined {
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : undefined;
}

export function pickTokenSecret(env: Record<string, string | undefined> = process.env): string | undefined {
  return usableSecret(env.PARTNER_PICK_TOKEN_SECRET);
}

/** Opaque viewer binding: the token body never carries the readable user id. */
function viewerTag(viewerUserId: string, secret: string): string {
  return createHmac("sha256", secret).update(`viewer:${viewerUserId}`).digest("base64url").slice(0, 22);
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signPickToken(payload: PickTokenPayload, rawSecret: string | undefined, now: Date = new Date()): string {
  const secret = usableSecret(rawSecret);
  if (!secret) throw new Error("PARTNER_PICK_TOKEN_SECRET is missing or shorter than 32 characters");
  const body = Buffer.from(
    JSON.stringify({
      source: payload.source,
      taxNumberBase: payload.taxNumberBase,
      v: viewerTag(payload.viewerUserId, secret),
      exp: now.getTime() + PICK_TOKEN_TTL_MS,
    })
  ).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function verifyPickToken(
  token: string,
  viewerUserId: string,
  rawSecret: string | undefined,
  now: Date = new Date()
): PickTokenVerdict {
  const secret = usableSecret(rawSecret);
  if (!secret) return { ok: false, reason: "no_secret" };
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [body, signature] = parts;

  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "bad_signature" };
  }

  let decoded: { source?: string; taxNumberBase?: string; v?: string; exp?: number };
  try {
    decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (
    typeof decoded.exp !== "number" ||
    typeof decoded.taxNumberBase !== "string" ||
    typeof decoded.v !== "string" ||
    (decoded.source !== "network" && decoded.source !== "directory" && decoded.source !== "nav")
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (decoded.exp < now.getTime()) return { ok: false, reason: "expired" };
  if (decoded.v !== viewerTag(viewerUserId, secret)) return { ok: false, reason: "viewer_mismatch" };
  return {
    ok: true,
    payload: { source: decoded.source, taxNumberBase: decoded.taxNumberBase, viewerUserId },
  };
}
