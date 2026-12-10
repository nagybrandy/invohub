import { createHmac } from "crypto";
import { isValidShopDomain, normalizeShopifyDomain, verifyOAuthCallback, verifyWebhookHmac } from "@/lib/shopify/verify";

const SECRET = "test-client-secret";

describe("isValidShopDomain", () => {
  it.each(["invohub-demo.myshopify.com", "9ywtz5-vb.myshopify.com"])("accepts %s", (d) => {
    expect(isValidShopDomain(d)).toBe(true);
  });
  it.each([
    "evil.com",
    "invohub.myshopify.com.evil.com",
    "-x.myshopify.com",
    "https://a.myshopify.com",
    "a.myshopify.com/admin",
    "",
    null,
  ])("rejects %s", (d) => {
    expect(isValidShopDomain(d)).toBe(false);
  });
});

describe("verifyWebhookHmac", () => {
  const body = JSON.stringify({ id: 1, total_price: "10.00" });
  const sig = createHmac("sha256", SECRET).update(body, "utf8").digest("base64");

  it("accepts the base64 HMAC-SHA256 of the raw body", () => {
    expect(verifyWebhookHmac(body, sig, SECRET)).toBe(true);
  });
  it("rejects a changed body, wrong secret, missing header or empty secret", () => {
    expect(verifyWebhookHmac(body + " ", sig, SECRET)).toBe(false);
    expect(verifyWebhookHmac(body, sig, "other")).toBe(false);
    expect(verifyWebhookHmac(body, null, SECRET)).toBe(false);
    expect(verifyWebhookHmac(body, sig, "")).toBe(false);
    expect(verifyWebhookHmac(body, "not-base64!!", SECRET)).toBe(false);
  });
});

describe("verifyOAuthCallback", () => {
  function signed(params: Record<string, string>) {
    const message = Object.entries(params)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join("&");
    const hmac = createHmac("sha256", SECRET).update(message).digest("hex");
    return new URLSearchParams({ ...params, hmac });
  }
  const base = { code: "abc", shop: "invohub-demo.myshopify.com", state: "nonce-1", timestamp: "1765360000" };
  const now = 1765360000 * 1000;

  it("accepts a correctly signed, fresh callback and returns shop + code + state", () => {
    expect(verifyOAuthCallback(signed(base), SECRET, now)).toEqual({
      ok: true,
      shop: "invohub-demo.myshopify.com",
      code: "abc",
      state: "nonce-1",
    });
  });
  it("rejects a tampered parameter", () => {
    const q = signed(base);
    q.set("shop", "other.myshopify.com");
    expect(verifyOAuthCallback(q, SECRET, now)).toEqual({ ok: false, reason: "badHmac" });
  });
  it("rejects a callback older than 10 minutes", () => {
    expect(verifyOAuthCallback(signed(base), SECRET, now + 11 * 60_000)).toEqual({ ok: false, reason: "expired" });
  });
  it("rejects a non-myshopify shop even when signed", () => {
    expect(verifyOAuthCallback(signed({ ...base, shop: "evil.com" }), SECRET, now)).toEqual({ ok: false, reason: "badShop" });
  });
  it("rejects a missing code", () => {
    const { code: _c, ...rest } = base;
    expect(verifyOAuthCallback(signed(rest), SECRET, now)).toEqual({ ok: false, reason: "missingParams" });
  });
});

describe("normalizeShopifyDomain", () => {
  it.each([
    ["9ywtz5-vb", "9ywtz5-vb.myshopify.com"],
    ["  Demo-Bolt.myshopify.com ", "demo-bolt.myshopify.com"],
    ["https://demo-bolt.myshopify.com/admin/orders", "demo-bolt.myshopify.com"],
    ["https://admin.shopify.com/store/9ywtz5-vb/access_account", "9ywtz5-vb.myshopify.com"],
    ["admin.shopify.com/store/demo", "demo.myshopify.com"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeShopifyDomain(input)).toBe(expected);
  });
  it.each(["mybolt.hu", "https://evil.com/x.myshopify.com", "", "a b", null, 42])("rejects %s", (input) => {
    expect(normalizeShopifyDomain(input)).toBeNull();
  });
});
