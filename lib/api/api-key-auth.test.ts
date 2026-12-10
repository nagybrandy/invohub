// lib/api/api-key-auth.test.ts
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api-keys/service", () => ({
  authenticateApiKey: jest.fn(),
}));

jest.mock("@/lib/webshop/auth-failure", () => ({ recordWebshopAuthFailure: jest.fn().mockResolvedValue(undefined) }));
import { recordWebshopAuthFailure } from "@/lib/webshop/auth-failure";
jest.mock("@/lib/api/rate-limit-shared", () => ({
  // Default: behave like the memory limiter (no DB in unit tests).
  checkRateLimitShared: jest.fn(async (...args: [string, number, number]) =>
    jest.requireActual("@/lib/api/rate-limit").checkRateLimit(...args)
  ),
}));

import { authenticateApiKey } from "@/lib/api-keys/service";
import { requireApiKey, requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";

const mockAuth = authenticateApiKey as jest.MockedFunction<typeof authenticateApiKey>;

describe("requireApiKey", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects missing credentials", async () => {
    const result = await requireApiKey(new Request("http://localhost/api/v1/invoices"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("accepts valid bearer credentials", async () => {
    mockAuth.mockResolvedValue({
      id: "k1",
      userId: "user-1",
      name: "Test",
      publicKey: "ih_pk_abc",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });

    const result = await requireApiKey(
      new Request("http://localhost/api/v1/invoices", {
        headers: { Authorization: "Bearer ih_pk_abc:ih_sk_xyz" },
      })
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.userId).toBe("user-1");
    }
  });

  it("rejects invalid secret", async () => {
    mockAuth.mockResolvedValue(null);
    const result = await requireApiKey(
      new Request("http://localhost/api/v1/invoices", {
        headers: { Authorization: "Bearer ih_pk_abc:ih_sk_bad" },
      })
    );
    expect(result.ok).toBe(false);
  });
});

describe("requireApiKeyForV1", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetRateLimitsForTests();
  });

  function validRequest() {
    return new Request("http://localhost/api/v1/invoices", {
      headers: { Authorization: "Bearer ih_pk_abc:ih_sk_xyz" },
    });
  }

  it("rejects missing credentials same as requireApiKey", async () => {
    const result = await requireApiKeyForV1(new Request("http://localhost/api/v1/invoices"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("accepts valid credentials under the rate limit", async () => {
    mockAuth.mockResolvedValue({
      id: "k1",
      userId: "user-1",
      name: "Test",
      publicKey: "ih_pk_abc",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });

    const result = await requireApiKeyForV1(validRequest());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.userId).toBe("user-1");
  });

  it("returns 429 with Retry-After once the per-key rate limit is exceeded", async () => {
    mockAuth.mockResolvedValue({
      id: "k1",
      userId: "user-1",
      name: "Test",
      publicKey: "ih_pk_abc",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });

    let last: Awaited<ReturnType<typeof requireApiKeyForV1>> | null = null;
    for (let i = 0; i < 200; i++) {
      last = await requireApiKeyForV1(validRequest());
    }

    expect(last?.ok).toBe(false);
    if (last && !last.ok) {
      expect(last.response.status).toBe(429);
      expect(last.response.headers.get("Retry-After")).toBeTruthy();
      const body = await last.response.json();
      expect(body.code).toBe("rateLimited");
    }
  });

  it("returns the exact 429 contract when the shared limiter blocks", async () => {
    mockAuth.mockResolvedValue({
      id: "k1",
      userId: "user-1",
      name: "Test",
      publicKey: "ih_pk_abc",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });
    (checkRateLimitShared as jest.Mock).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 17 });

    const result = await requireApiKeyForV1(validRequest());

    expect(checkRateLimitShared).toHaveBeenCalledWith("v1:k1", 120, 60_000);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(429);
      expect(result.response.headers.get("Retry-After")).toBe("17");
      expect(await result.response.json()).toEqual({
        error: "Rate limit exceeded. Try again later.",
        code: "rateLimited",
      });
    }
  });

  it("keeps separate rate-limit buckets per API key id", async () => {
    mockAuth.mockResolvedValue({
      id: "k1",
      userId: "user-1",
      name: "Test",
      publicKey: "ih_pk_abc",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });
    for (let i = 0; i < 200; i++) {
      await requireApiKeyForV1(validRequest());
    }

    mockAuth.mockResolvedValueOnce({
      id: "k2",
      userId: "user-2",
      name: "Test 2",
      publicKey: "ih_pk_def",
      enabled: true,
      lastUsedAt: null,
      createdAt: "",
      updatedAt: "",
    });
    const otherKey = await requireApiKeyForV1(
      new Request("http://localhost/api/v1/invoices", {
        headers: { Authorization: "Bearer ih_pk_def:ih_sk_xyz" },
      })
    );
    expect(otherKey.ok).toBe(true);
  });
});

describe("webshop auth-failure hook", () => {
  const rec = recordWebshopAuthFailure as jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    resetRateLimitsForTests();
  });

  it("reports only the public part when authentication fails", async () => {
    mockAuth.mockResolvedValue(null);
    const r = await requireApiKey(new Request("http://x/api/v1/webshop/ping", { headers: { Authorization: "Bearer ih_pk_x:ih_sk_SECRET" } }));
    expect(r.ok).toBe(false);
    expect(rec).toHaveBeenCalledTimes(1);
    expect(rec.mock.calls[0]).toEqual(["ih_pk_x"]);
  });

  it("reports a scope mismatch by public key", async () => {
    mockAuth.mockResolvedValue({ id: "k9", userId: "u", publicKey: "ih_pk_y", scopes: ["webshop:taxpayer"] } as never);
    const r = await requireApiKeyForV1(new Request("http://x/api/v1/webshop/ping", { headers: { Authorization: "Bearer ih_pk_y:ih_sk_z" } }), { scope: "webshop:orders" });
    expect(r.ok).toBe(false);
    expect(rec).toHaveBeenCalledWith("ih_pk_y");
  });

  it("does not report successful authentication", async () => {
    mockAuth.mockResolvedValue({ id: "k1", userId: "u", publicKey: "ih_pk_y", scopes: null } as never);
    await requireApiKeyForV1(new Request("http://x/api/v1/invoices", { headers: { Authorization: "Bearer ih_pk_y:ih_sk_z" } }));
    expect(rec).not.toHaveBeenCalled();
  });
});

describe("jsonApiResponse — public v1 shape", () => {
  it("never leaks the transient partnerAutoSave field", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { jsonApiResponse } = require("@/lib/api/api-key-auth");
    const res = jsonApiResponse({
      invoice: { id: "i1", partnerAutoSave: { action: "created", clientId: "c1", changed: [] } },
      nav: null,
    });
    expect(await res.json()).toEqual({ invoice: { id: "i1" }, nav: null });
  });
});
