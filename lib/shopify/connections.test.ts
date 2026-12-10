// Mocks @/db with a thenable chain: every awaited query pops the next queued result.
const queue: unknown[] = [];
const calls: { op: string; args: unknown[] }[] = [];
jest.mock("@/db", () => {
  const make = (): unknown =>
    new Proxy(
      {},
      {
        get: (_t, prop: string) => {
          if (prop === "then") {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(queue.shift())
                .then((v) => {
                  if (v instanceof Error) throw v;
                  return v;
                })
                .then(res, rej);
          }
          return (...args: unknown[]) => {
            calls.push({ op: prop, args });
            return make();
          };
        },
      }
    );
  return { db: make() };
});

import {
  connectShopifyShop,
  findLiveShopifyConnection,
  redactShopifyOrders,
  shopNameOf,
  shopUrlOf,
  ShopifyShopTakenError,
} from "@/lib/shopify/connections";

const SHOP = "demo-bolt.myshopify.com";
const NOW = new Date("2026-12-10T12:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  userId: "u1",
  name: "demo-bolt",
  status: "active",
  settings: {},
  createdAt: NOW,
  ...over,
});

beforeEach(() => {
  queue.length = 0;
  calls.length = 0;
});

describe("shopify connections", () => {
  it("derives the stored URL and display name from the shop domain", () => {
    expect(shopUrlOf("Demo-Bolt.myshopify.com")).toBe("https://demo-bolt.myshopify.com");
    expect(shopNameOf(SHOP)).toBe("demo-bolt");
  });

  it("finds the live connection for a shop", async () => {
    queue.push([row()]);
    await expect(findLiveShopifyConnection(SHOP)).resolves.toMatchObject({ id: "c1", userId: "u1" });
    queue.push([]);
    await expect(findLiveShopifyConnection(SHOP)).resolves.toBeNull();
  });

  it("creates an active connection without an API key on first install", async () => {
    queue.push([], [{ id: "new1" }]);
    await expect(connectShopifyShop("u1", SHOP, NOW)).resolves.toEqual({ connectionId: "new1", created: true });
    const values = calls.find((c) => c.op === "values")?.args[0] as Record<string, unknown>;
    expect(values).toMatchObject({
      userId: "u1",
      platform: "shopify",
      shopUrl: "https://demo-bolt.myshopify.com",
      apiKeyId: null,
      status: "active",
    });
  });

  it("re-installing on the same account reuses the connection", async () => {
    queue.push([row()], undefined);
    await expect(connectShopifyShop("u1", SHOP, NOW)).resolves.toEqual({ connectionId: "c1", created: false });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("refuses a shop that another account has connected", async () => {
    queue.push([row({ userId: "someone-else" })]);
    await expect(connectShopifyShop("u1", SHOP, NOW)).rejects.toBeInstanceOf(ShopifyShopTakenError);
  });

  it("refuses when it loses the unique-index race to another account", async () => {
    queue.push([], new Error("duplicate key"), [row({ userId: "someone-else" })]);
    await expect(connectShopifyShop("u1", SHOP, NOW)).rejects.toBeInstanceOf(ShopifyShopTakenError);
  });

  it("redacts only when the shop and orders are known", async () => {
    queue.push([]);
    await redactShopifyOrders(SHOP, ["1"]);
    expect(calls.some((c) => c.op === "update")).toBe(false);
    queue.push([{ id: "c1" }], undefined);
    await redactShopifyOrders(SHOP, ["1", "2"]);
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ orderSnapshot: null });
  });
});
