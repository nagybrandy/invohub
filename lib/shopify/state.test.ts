import { createState, STATE_TTL_MS, verifyState } from "@/lib/shopify/state";

const SECRET = "s3cret";
const NOW = 1_765_360_000_000;

describe("OAuth state", () => {
  it("round-trips the account and shop", () => {
    const s = createState("u1", "a.myshopify.com", SECRET, NOW);
    expect(verifyState(s, SECRET, NOW + 1000)).toEqual({ ok: true, userId: "u1", shop: "a.myshopify.com" });
  });
  it("is unique per call", () => {
    expect(createState("u1", "a.myshopify.com", SECRET, NOW)).not.toBe(createState("u1", "a.myshopify.com", SECRET, NOW));
  });
  it("expires", () => {
    const s = createState("u1", "a.myshopify.com", SECRET, NOW);
    expect(verifyState(s, SECRET, NOW + STATE_TTL_MS + 1)).toEqual({ ok: false });
  });
  it("rejects a forged or altered state", () => {
    const s = createState("u1", "a.myshopify.com", SECRET, NOW);
    const [body, sig] = s.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "attacker", s: "a.myshopify.com", e: NOW + 60_000, n: "x" })).toString("base64url");
    expect(verifyState(`${forged}.${sig}`, SECRET, NOW)).toEqual({ ok: false });
    expect(verifyState(s, "other-secret", NOW)).toEqual({ ok: false });
    expect(verifyState(`${body}`, SECRET, NOW)).toEqual({ ok: false });
    expect(verifyState("", SECRET, NOW)).toEqual({ ok: false });
  });
});
