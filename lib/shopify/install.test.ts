import { createHmac } from "crypto";
import { finishInstall, startInstall, type CallbackDeps } from "@/lib/shopify/install";
import { ShopifyOAuthError } from "@/lib/shopify/oauth";
import { createState } from "@/lib/shopify/state";

const cfg = { clientId: "cid", clientSecret: "csecret", appBaseUrl: "https://www.invohub.hu" };
const SHOP = "demo.myshopify.com";
const NOW = 1_765_360_000_000;
const owner = { userId: "u1", canManage: true };

const result = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe("startInstall", () => {
  it("redirects a signed-in owner to Shopify's consent page with a signed state", () => {
    const url = new URL(startInstall(cfg, "Demo.myshopify.com", owner, NOW));
    expect(url.host).toBe(SHOP);
    expect(url.searchParams.get("state")).toMatch(/^[\w-]+\.[\w-]+$/);
  });
  it("sends a signed-out visitor to settings with the shop remembered", () => {
    expect(startInstall(cfg, SHOP, null, NOW)).toBe("https://www.invohub.hu/settings/webshop?shopifyShop=demo.myshopify.com");
  });
  it.each([
    [null, SHOP, owner, "notConfigured"],
    [cfg, "evil.com", owner, "invalidShop"],
    [cfg, null, owner, "invalidShop"],
    [cfg, SHOP, { userId: "u1", canManage: false }, "forbidden"],
  ] as const)("refuses (%#) with %s", (c, shop, viewer, code) => {
    expect(result(startInstall(c, shop, viewer, NOW)).shopify).toBe(code);
  });
});

describe("finishInstall", () => {
  function callback(over: Record<string, string> = {}, state = createState("u1", SHOP, cfg.clientSecret, NOW)) {
    const params: Record<string, string> = { code: "c1", shop: SHOP, state, timestamp: String(NOW / 1000), ...over };
    const message = Object.entries(params)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join("&");
    return new URLSearchParams({ ...params, hmac: createHmac("sha256", cfg.clientSecret).update(message).digest("hex") });
  }
  function deps(over: Partial<CallbackDeps> = {}): CallbackDeps {
    return {
      exchangeCode: jest.fn(async () => "tok"),
      registerWebhooks: jest.fn(async () => undefined),
      checkQuota: jest.fn(async () => undefined),
      connect: jest.fn(async () => undefined),
      isQuotaError: (e) => e instanceof Error && e.message === "quota",
      isShopTakenError: (e) => e instanceof Error && e.message === "taken",
      log: jest.fn(),
      ...over,
    };
  }

  it("exchanges the code, registers webhooks and connects the shop", async () => {
    const d = deps();
    const url = await finishInstall(cfg, callback(), owner, NOW, d);
    expect(result(url)).toEqual({ shopify: "connected" });
    expect(d.exchangeCode).toHaveBeenCalledWith(SHOP, "c1");
    expect(d.registerWebhooks).toHaveBeenCalledWith(SHOP, "tok");
    expect(d.connect).toHaveBeenCalledWith("u1", SHOP);
  });

  it("refuses a callback signed by someone else, for another shop's state, or for another account", async () => {
    const d = deps();
    const tampered = callback();
    tampered.set("code", "other");
    expect(result(await finishInstall(cfg, tampered, owner, NOW, d)).shopify).toBe("invalidRequest");
    const otherShopState = createState("u1", "other.myshopify.com", cfg.clientSecret, NOW);
    expect(result(await finishInstall(cfg, callback({}, otherShopState), owner, NOW, d)).shopify).toBe("invalidRequest");
    expect(result(await finishInstall(cfg, callback(), { userId: "u2", canManage: true }, NOW, d)).shopify).toBe("accountMismatch");
    expect(result(await finishInstall(cfg, callback(), null, NOW, d)).shopify).toBe("accountMismatch");
    expect(d.exchangeCode).not.toHaveBeenCalled();
  });

  it.each([
    ["quotaReached", { checkQuota: async () => Promise.reject(new Error("quota")) }],
    ["shopTaken", { connect: async () => Promise.reject(new Error("taken")) }],
    ["tokenExchangeFailed", { exchangeCode: async () => Promise.reject(new ShopifyOAuthError("tokenExchangeFailed")) }],
    ["webhookRegistrationFailed", { registerWebhooks: async () => Promise.reject(new ShopifyOAuthError("webhookRegistrationFailed")) }],
    ["internalError", { connect: async () => Promise.reject(new Error("db down")) }],
  ] as const)("maps failures to %s", async (code, over) => {
    expect(result(await finishInstall(cfg, callback(), owner, NOW, deps(over as Partial<CallbackDeps>))).shopify).toBe(code);
  });

  it("does not touch Shopify when the plan has no room", async () => {
    const d = deps({ checkQuota: async () => Promise.reject(new Error("quota")) });
    await finishInstall(cfg, callback(), owner, NOW, d);
    expect(d.exchangeCode).not.toHaveBeenCalled();
  });
});

describe("shopifyConnectEnabled", () => {
  const { shopifyConnectEnabled } = jest.requireActual("@/lib/shopify/config") as typeof import("@/lib/shopify/config");
  it("needs the switch and both credentials", () => {
    const creds = { SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b" };
    expect(shopifyConnectEnabled({ ...creds, SHOPIFY_CONNECT_ENABLED: "1" })).toBe(true);
    expect(shopifyConnectEnabled(creds)).toBe(false);
    expect(shopifyConnectEnabled({ SHOPIFY_CONNECT_ENABLED: "1", SHOPIFY_CLIENT_ID: "a" })).toBe(false);
  });
  it("accepts a pasted admin URL as the shop", () => {
    const url = new URL(startInstall(cfg, "https://admin.shopify.com/store/demo/settings", owner, NOW));
    expect(url.host).toBe(SHOP);
  });
});
