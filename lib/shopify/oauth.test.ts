import { authorizeUrl, exchangeCode, registerWebhooks, ShopifyOAuthError, type FetchLike } from "@/lib/shopify/oauth";

const cfg = { clientId: "cid", clientSecret: "csecret", appBaseUrl: "https://www.invohub.hu" };
const SHOP = "demo.myshopify.com";
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("authorizeUrl", () => {
  it("asks only for read_orders and returns to the fixed callback", () => {
    const url = new URL(authorizeUrl(cfg, SHOP, "st"));
    expect(url.origin + url.pathname).toBe("https://demo.myshopify.com/admin/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "cid",
      scope: "read_orders",
      redirect_uri: "https://www.invohub.hu/api/shopify/callback",
      state: "st",
    });
  });
});

describe("exchangeCode", () => {
  it("requests an expiring offline token and returns it", async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () =>
      reply(200, { access_token: "shpat_x", scope: "read_orders", expires_in: 3600 })
    );
    await expect(exchangeCode(cfg, SHOP, "code1", fetchFn)).resolves.toBe("shpat_x");
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://demo.myshopify.com/admin/oauth/access_token");
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
      client_id: "cid",
      client_secret: "csecret",
      code: "code1",
      expiring: "1",
    });
  });
  it("accepts write_orders as covering read_orders", async () => {
    await expect(exchangeCode(cfg, SHOP, "c", async () => reply(200, { access_token: "t", scope: "write_orders" }))).resolves.toBe("t");
  });
  it("fails on HTTP error, missing token or missing scope", async () => {
    await expect(exchangeCode(cfg, SHOP, "c", async () => reply(400, {}))).rejects.toMatchObject({ code: "tokenExchangeFailed" });
    await expect(exchangeCode(cfg, SHOP, "c", async () => reply(200, { scope: "read_orders" }))).rejects.toMatchObject({ code: "tokenExchangeFailed" });
    await expect(exchangeCode(cfg, SHOP, "c", async () => reply(200, { access_token: "t", scope: "read_products" }))).rejects.toBeInstanceOf(
      ShopifyOAuthError
    );
  });
});

describe("registerWebhooks", () => {
  const okBody = { data: { webhookSubscriptionCreate: { webhookSubscription: { id: "gid://1" }, userErrors: [] } } };

  it("subscribes orders/paid, refunds/create and app/uninstalled to the webhook URL", async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () => reply(200, okBody));
    await registerWebhooks(cfg, SHOP, "tok", fetchFn);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    const sent = fetchFn.mock.calls.map(([url, init]) => ({ url, token: init.headers["X-Shopify-Access-Token"], vars: JSON.parse(init.body).variables }));
    expect(sent.map((s) => s.vars.topic)).toEqual(["ORDERS_PAID", "REFUNDS_CREATE", "APP_UNINSTALLED"]);
    expect(sent[0]).toMatchObject({
      url: "https://demo.myshopify.com/admin/api/2026-10/graphql.json",
      token: "tok",
      vars: { input: { uri: "https://www.invohub.hu/api/shopify/webhooks" } },
    });
  });
  it("treats an existing subscription as success", async () => {
    const taken = { data: { webhookSubscriptionCreate: { userErrors: [{ message: "Address for this topic has already been taken" }] } } };
    await expect(registerWebhooks(cfg, SHOP, "tok", async () => reply(200, taken))).resolves.toBeUndefined();
  });
  it("fails on other user errors, GraphQL errors or HTTP errors", async () => {
    const bad = { data: { webhookSubscriptionCreate: { userErrors: [{ message: "Access denied" }] } } };
    await expect(registerWebhooks(cfg, SHOP, "tok", async () => reply(200, bad))).rejects.toMatchObject({ code: "webhookRegistrationFailed" });
    await expect(registerWebhooks(cfg, SHOP, "tok", async () => reply(200, { errors: [{}] }))).rejects.toMatchObject({ code: "webhookRegistrationFailed" });
    await expect(registerWebhooks(cfg, SHOP, "tok", async () => reply(401, {}))).rejects.toMatchObject({ code: "webhookRegistrationFailed" });
  });
});
