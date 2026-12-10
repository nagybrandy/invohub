// lib/shopify/state.ts
// OAuth `state`: a signed, short-lived token binding the install to the
// InvoHub account that started it and to the shop it asked for. Stateless (no
// table); the callback also requires the same signed-in account.
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const STATE_TTL_MS = 10 * 60_000;
const DOMAIN = "invohub-shopify-state:v1:";

type Payload = { u: string; s: string; e: number; n: string };

const b64url = (b: Buffer) => b.toString("base64url");
const sign = (body: string, secret: string) => b64url(createHmac("sha256", secret).update(DOMAIN + body).digest());

export function createState(userId: string, shop: string, secret: string, nowMs: number): string {
  const payload: Payload = { u: userId, s: shop, e: nowMs + STATE_TTL_MS, n: b64url(randomBytes(12)) };
  const body = b64url(Buffer.from(JSON.stringify(payload), "utf8"));
  return `${body}.${sign(body, secret)}`;
}

export function verifyState(
  state: string,
  secret: string,
  nowMs: number
): { ok: true; userId: string; shop: string } | { ok: false } {
  const [body, sig, extra] = state.split(".");
  if (!body || !sig || extra !== undefined || !secret) return { ok: false };
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false };
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
  } catch {
    return { ok: false };
  }
  if (typeof payload.u !== "string" || typeof payload.s !== "string" || typeof payload.e !== "number") return { ok: false };
  if (nowMs > payload.e) return { ok: false };
  return { ok: true, userId: payload.u, shop: payload.s };
}
