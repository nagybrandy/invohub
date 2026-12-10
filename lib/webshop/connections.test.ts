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
      },
    );
  return { db: make() };
});

jest.mock("@/db/transaction", () => ({
  runInTransaction: (fn: (tx: unknown) => Promise<unknown>) => fn(jest.requireMock("@/db").db),
}));

const mockCreateApiKey = jest.fn();
const mockRevokeApiKey = jest.fn();
jest.mock("@/lib/api-keys/service", () => ({
  createApiKey: (...a: unknown[]) => mockCreateApiKey(...a),
  revokeApiKey: (...a: unknown[]) => mockRevokeApiKey(...a),
}));

import {
  createConnection,
  disableConnection,
  listConnections,
  rotateConnectionKey,
  WebshopConflictError,
  WebshopValidationError,
  countConnections,
} from "@/lib/webshop/connections";

const NOW = new Date("2026-12-05T12:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  userId: "u1",
  platform: "woocommerce",
  name: "Minta Bolt",
  shopUrl: "https://minta.hu",
  apiKeyId: "k1",
  status: "active",
  pluginVersion: "0.1.0",
  lastSeenAt: new Date("2026-12-05T10:00:00Z"),
  lastSeenMode: "live",
  lastOrderAt: new Date("2026-12-04T10:00:00Z"),
  lastAuthFailureAt: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  ...over,
});

beforeEach(() => {
  queue.length = 0;
  calls.length = 0;
  jest.clearAllMocks();
});

describe("listConnections", () => {
  it("maps rows to views with a masked key and month counters, never a secret", async () => {
    queue.push(
      [{ connection: row(), publicKey: "ih_pk_aaaabbbbccccdddd4f2a" }],
      [
        { connectionId: "c1", state: "draft", n: 3 },
        { connectionId: "c1", state: "finalized", n: 5 },
        { connectionId: "c1", state: "discarded", n: 1 },
      ],
    );
    const [view] = await listConnections("u1", NOW);
    expect(view).toMatchObject({
      id: "c1",
      name: "Minta Bolt",
      displayStatus: "active",
      maskedKey: "ih_pk_…4f2a",
      counters: { received: 9, drafts: 3, finalized: 5 },
    });
    expect(JSON.stringify(view)).not.toMatch(/secret/i);
  });

  it("has no masked key once the key was revoked", async () => {
    queue.push([{ connection: row({ apiKeyId: null, status: "disabled" }), publicKey: null }], []);
    const [view] = await listConnections("u1", NOW);
    expect(view.maskedKey).toBeNull();
    expect(view.displayStatus).toBe("disabled");
  });
});

describe("createConnection", () => {
  const created = { id: "k9", publicKey: "ih_pk_x1234", secretKey: "ih_sk_secret" };

  it("creates a webshop-scoped key and a pending connection and returns the secret once", async () => {
    mockCreateApiKey.mockResolvedValue(created);
    queue.push([row({ id: "c9", apiKeyId: "k9", status: "pending", lastSeenAt: null })]);
    const out = await createConnection("u1", { platform: "woocommerce", name: " Minta Bolt ", shopUrl: "minta.hu/shop" });
    expect(mockCreateApiKey).toHaveBeenCalledWith("u1", expect.stringContaining("Minta Bolt"), {
      scopes: ["webshop:orders", "webshop:taxpayer"],
    });
    const values = calls.find((c) => c.op === "values")?.args[0] as Record<string, unknown>;
    expect(values).toMatchObject({
      userId: "u1",
      platform: "woocommerce",
      name: "Minta Bolt",
      shopUrl: "https://minta.hu",
      apiKeyId: "k9",
      status: "pending",
    });
    expect(JSON.stringify(values)).not.toContain("ih_sk_secret");
    expect(out.secretKey).toBe("ih_sk_secret");
    expect(out.publicKey).toBe("ih_pk_x1234");
  });

  it("rejects coming-soon platforms, bad urls and empty names before creating a key", async () => {
    for (const input of [
      { platform: "shopify", name: "X", shopUrl: "https://x.hu" },
      { platform: "woocommerce", name: "X", shopUrl: "http://x.hu" },
      { platform: "woocommerce", name: "  ", shopUrl: "https://x.hu" },
    ]) {
      await expect(createConnection("u1", input)).rejects.toBeInstanceOf(WebshopValidationError);
    }
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("revokes the fresh key when the connection insert fails", async () => {
    mockCreateApiKey.mockResolvedValue(created);
    queue.push(new Error("db down"));
    await expect(createConnection("u1", { platform: "woocommerce", name: "X", shopUrl: "https://x.hu" })).rejects.toThrow(
      "db down",
    );
    expect(mockRevokeApiKey).toHaveBeenCalledWith("u1", "k9");
  });
});

describe("rotateConnectionKey", () => {
  it("swaps the key (guarded on the old key) and deletes the old key in one transaction, returning the new secret once", async () => {
    queue.push([row()]); // lookup
    mockCreateApiKey.mockResolvedValue({ id: "k2", publicKey: "ih_pk_new", secretKey: "ih_sk_new" });
    queue.push([{ id: "c1" }]); // update returning
    queue.push(undefined); // delete old key
    const out = await rotateConnectionKey("u1", "c1");
    expect(out).toEqual({ publicKey: "ih_pk_new", secretKey: "ih_sk_new" });
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ apiKeyId: "k2" });
    expect(calls.some((c) => c.op === "delete")).toBe(true);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("conflicts (and discards the fresh key) when the guard matches no row", async () => {
    queue.push([row()]);
    mockCreateApiKey.mockResolvedValue({ id: "k2", publicKey: "p", secretKey: "s" });
    queue.push([]); // guarded update matched nothing
    await expect(rotateConnectionKey("u1", "c1")).rejects.toBeInstanceOf(WebshopConflictError);
    expect(calls.some((c) => c.op === "delete")).toBe(false);
    expect(mockRevokeApiKey).toHaveBeenCalledWith("u1", "k2");
  });

  it("returns null for an unknown or disabled connection and creates nothing", async () => {
    queue.push([]);
    expect(await rotateConnectionKey("u1", "nope")).toBeNull();
    queue.push([row({ status: "disabled", apiKeyId: null })]);
    expect(await rotateConnectionKey("u1", "c1")).toBeNull();
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });
});

describe("disableConnection", () => {
  it("revokes the key and marks the connection disabled, keeping the row", async () => {
    queue.push([row()]);
    queue.push(undefined);
    expect(await disableConnection("u1", "c1")).toBe(true);
    expect(mockRevokeApiKey).toHaveBeenCalledWith("u1", "k1");
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ status: "disabled", apiKeyId: null });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });

  it("is false for an unknown connection", async () => {
    queue.push([]);
    expect(await disableConnection("u1", "nope")).toBe(false);
  });
});

describe("countConnections (plan limit)", () => {
  it("returns the number of the account's connections", async () => {
    queue.push([{ n: 2 }]);
    expect(await countConnections("u1")).toBe(2);
    queue.push([]);
    expect(await countConnections("u1")).toBe(0);
  });
});
