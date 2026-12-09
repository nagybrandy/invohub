// lib/api/cron-auth.ts
// Shared Vercel-cron bearer check: fails closed without CRON_SECRET and compares
// in constant time (equal-length buffers; a length mismatch is simply false).
import { timingSafeEqual } from "crypto";

export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}
