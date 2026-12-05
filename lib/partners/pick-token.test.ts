/** @jest-environment node */
import { signPickToken, verifyPickToken, PICK_TOKEN_TTL_MS } from "@/lib/partners/pick-token";

// Test-only value; the real secret comes from PARTNER_PICK_TOKEN_SECRET.
const SECRET = "test-secret-not-a-real-one-0123456789";
const payload = { source: "nav" as const, taxNumberBase: "12345678", viewerUserId: "u1" };
const now = new Date("2026-12-05T10:00:00Z");

describe("pickToken", () => {
  it("round-trips for the viewer it was issued to", () => {
    const token = signPickToken(payload, SECRET, now);
    expect(verifyPickToken(token, "u1", SECRET, now)).toEqual({ ok: true, payload });
  });

  it("is a two-part body.signature string", () => {
    expect(signPickToken(payload, SECRET, now).split(".")).toHaveLength(2);
  });

  it("rejects a tampered payload or signature", () => {
    const token = signPickToken(payload, SECRET, now);
    const [body, sig] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...payload, taxNumberBase: "99999999", exp: now.getTime() + 1000 })
    ).toString("base64url");
    expect(verifyPickToken(`${forged}.${sig}`, "u1", SECRET, now).ok).toBe(false);
    expect(verifyPickToken(`${body}.${sig.slice(0, -2)}xx`, "u1", SECRET, now).ok).toBe(false);
    expect(verifyPickToken("garbage", "u1", SECRET, now).ok).toBe(false);
    expect(verifyPickToken("", "u1", SECRET, now).ok).toBe(false);
  });

  it("rejects an expired token", () => {
    const token = signPickToken(payload, SECRET, now);
    const later = new Date(now.getTime() + PICK_TOKEN_TTL_MS + 1);
    expect(verifyPickToken(token, "u1", SECRET, later)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token used by another user", () => {
    const token = signPickToken(payload, SECRET, now);
    expect(verifyPickToken(token, "u2", SECRET, now)).toEqual({ ok: false, reason: "viewer_mismatch" });
  });

  it("rejects a token signed with another secret", () => {
    const token = signPickToken(payload, "another-secret-0123456789abcdef", now);
    expect(verifyPickToken(token, "u1", SECRET, now).ok).toBe(false);
  });

  it("refuses to sign or verify without a secret (fail closed)", () => {
    expect(() => signPickToken(payload, "", now)).toThrow();
    expect(() => signPickToken(payload, undefined, now)).toThrow();
    expect(verifyPickToken("a.b", "u1", undefined, now)).toEqual({ ok: false, reason: "no_secret" });
  });

  it("lives for 10 minutes", () => {
    expect(PICK_TOKEN_TTL_MS).toBe(10 * 60 * 1000);
  });
});
