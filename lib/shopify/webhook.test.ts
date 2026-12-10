import { huB2cGross } from "@/lib/shopify/fixtures";
import { handleShopifyWebhook, shopifyRefundToNotice, type ShopifyWebhookDeps } from "@/lib/shopify/webhook";

const SHOP = "demo.myshopify.com";
const connection = { id: "c1", userId: "u1", name: "demo", status: "active", settings: {}, createdAt: "2026-12-01T00:00:00Z" };

function deps(over: Partial<ShopifyWebhookDeps> = {}): ShopifyWebhookDeps {
  return {
    findConnection: jest.fn(async () => connection),
    processOrder: jest.fn(async () => ({ status: 201, body: { outcome: "draft" } })),
    handleRefund: jest.fn(async () => ({ status: 202 })),
    disconnectShop: jest.fn(async () => undefined),
    redactOrders: jest.fn(async () => undefined),
    redactShop: jest.fn(async () => undefined),
    log: jest.fn(),
    ...over,
  };
}

const refund = {
  id: 9001,
  order_id: 5550001112223,
  created_at: "2026-12-11T09:00:00+01:00",
  processed_at: "2026-12-11T09:00:01+01:00",
  note: "Sérült termék",
  transactions: [{ kind: "refund", status: "success", amount: "5080.00", currency: "HUF", test: false }],
};

describe("handleShopifyWebhook", () => {
  it("turns orders/paid into the shared webshop order for the shop's connection", async () => {
    const d = deps();
    const res = await handleShopifyWebhook({ topic: "orders/paid", shop: SHOP, body: huB2cGross }, d);
    expect(res).toEqual({ status: 200, body: { ok: true, outcome: "draft" } });
    expect(d.findConnection).toHaveBeenCalledWith(SHOP);
    expect(d.processOrder).toHaveBeenCalledWith(connection, expect.objectContaining({ order: expect.objectContaining({ id: "5550001112223" }) }));
  });

  it("acknowledges orders of shops without a live connection and unreadable payloads (no retry)", async () => {
    const none = deps({ findConnection: jest.fn(async () => null) });
    expect((await handleShopifyWebhook({ topic: "orders/paid", shop: SHOP, body: huB2cGross }, none)).body).toMatchObject({ ignored: "noConnection" });
    const d = deps();
    expect((await handleShopifyWebhook({ topic: "orders/paid", shop: SHOP, body: { id: 1 } }, d)).body).toMatchObject({ ignored: "invalidOrder" });
    expect(d.processOrder).not.toHaveBeenCalled();
  });

  it("asks Shopify to retry when the order is in progress or processing failed", async () => {
    for (const status of [409, 500]) {
      const d = deps({ processOrder: jest.fn(async () => ({ status, body: {} })) });
      expect((await handleShopifyWebhook({ topic: "orders/paid", shop: SHOP, body: huB2cGross }, d)).status).toBe(status);
    }
  });

  it("passes refunds on as notices (never a storno)", async () => {
    const d = deps();
    expect((await handleShopifyWebhook({ topic: "refunds/create", shop: SHOP, body: refund }, d)).status).toBe(200);
    expect(d.handleRefund).toHaveBeenCalledWith(
      connection,
      "5550001112223",
      expect.objectContaining({ refundId: "9001", amount: 5080, currency: "HUF", mode: "live", type: "refund" })
    );
  });

  it("disconnects on app/uninstalled and redacts on the compliance topics", async () => {
    const d = deps();
    await handleShopifyWebhook({ topic: "app/uninstalled", shop: SHOP, body: {} }, d);
    expect(d.disconnectShop).toHaveBeenCalledWith(SHOP);
    await handleShopifyWebhook({ topic: "customers/redact", shop: SHOP, body: { orders_to_redact: [1, 2] } }, d);
    expect(d.redactOrders).toHaveBeenCalledWith(SHOP, ["1", "2"]);
    await handleShopifyWebhook({ topic: "shop/redact", shop: SHOP, body: { shop_domain: SHOP } }, d);
    expect(d.redactShop).toHaveBeenCalledWith(SHOP);
    expect((await handleShopifyWebhook({ topic: "customers/data_request", shop: SHOP, body: {} }, d)).status).toBe(200);
    expect(d.findConnection).not.toHaveBeenCalled();
  });

  it("acknowledges unknown topics", async () => {
    expect((await handleShopifyWebhook({ topic: "products/update", shop: SHOP, body: {} }, deps())).body).toMatchObject({ ignored: "unknownTopic" });
  });
});

describe("shopifyRefundToNotice", () => {
  it("sums successful refund transactions and flags all-test refunds", () => {
    const mixed = { ...refund, transactions: [...refund.transactions, { kind: "refund", status: "failure", amount: "100.00", currency: "HUF" }] };
    expect(shopifyRefundToNotice(mixed)?.notice.amount).toBe(5080);
    const test = { ...refund, transactions: [{ ...refund.transactions[0], test: true }] };
    expect(shopifyRefundToNotice(test)?.notice.mode).toBe("test");
  });
  it("returns null without ids or a date", () => {
    expect(shopifyRefundToNotice({ ...refund, order_id: undefined })).toBeNull();
    expect(shopifyRefundToNotice({ ...refund, created_at: undefined, processed_at: undefined })).toBeNull();
    expect(shopifyRefundToNotice("x")).toBeNull();
  });
});
