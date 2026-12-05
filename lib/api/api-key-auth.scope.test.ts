jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api-keys/service", () => ({ authenticateApiKey: jest.fn() }));

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { authenticateApiKey } from "@/lib/api-keys/service";

const auth = authenticateApiKey as jest.Mock;
let n = 0;
function req() {
  return new Request("http://x/api/v1/y", { headers: { Authorization: "Bearer pk:sk" } });
}
function record(scopes: string[] | null) {
  n += 1;
  return { id: `key${n}`, userId: "u1", scopes } as never;
}

describe("requireApiKeyForV1 scopes", () => {
  it("legacy key passes with and without a declared scope", async () => {
    auth.mockResolvedValue(record(null));
    expect((await requireApiKeyForV1(req())).ok).toBe(true);
    auth.mockResolvedValue(record(null));
    expect((await requireApiKeyForV1(req(), { scope: "webshop:orders" })).ok).toBe(true);
  });

  it("restricted key gets 403 insufficientScope on an undeclared route", async () => {
    auth.mockResolvedValue(record(["webshop:orders"]));
    const r = await requireApiKeyForV1(req());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(403);
      expect((await r.response.json()).code).toBe("insufficientScope");
    }
  });

  it("restricted key passes only on a matching declared scope", async () => {
    auth.mockResolvedValue(record(["webshop:orders"]));
    expect((await requireApiKeyForV1(req(), { scope: "webshop:orders" })).ok).toBe(true);
    auth.mockResolvedValue(record(["webshop:taxpayer"]));
    const r = await requireApiKeyForV1(req(), { scope: "webshop:orders" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const body = await r.response.json();
      expect(r.response.status).toBe(403);
      expect(body.requiredScope).toBe("webshop:orders");
    }
  });
});

// Behavioural route sweep: every v1 handler outside webshop/ is called with a
// webshop-scoped (restricted) key and must answer 403 insufficientScope. The
// routes are enumerated from the filesystem, so a new v1 route that a webshop
// key could reach fails the build.
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith("+api.ts") ? [p] : [];
  });
}
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

describe("v1 route sweep (behavioural)", () => {
  const files = walk(join(process.cwd(), "app/api/v1"));
  const outside = files.filter((f) => !f.includes("/v1/webshop/"));
  it("finds routes", () => expect(outside.length).toBeGreaterThan(5));

  for (const f of outside) {
    const name = f.split("/api/v1/")[1];
    it(`${name}: every handler rejects a webshop-scoped key with 403`, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(f) as Record<string, unknown>;
      const handlers = METHODS.filter((m) => typeof mod[m] === "function");
      expect(handlers.length).toBeGreaterThan(0);
      for (const m of handlers) {
        auth.mockResolvedValue(record(["webshop:orders", "webshop:taxpayer"]));
        const res = await (mod[m] as (r: Request, c: unknown) => Promise<Response>)(
          new Request("http://x/api/v1/y", {
            method: m,
            headers: { Authorization: "Bearer pk:sk", "content-type": "application/json" },
            body: m === "GET" || m === "DELETE" ? undefined : "{}",
          }),
          { id: "x" }
        );
        expect([name, m, res.status]).toEqual([name, m, 403]);
        expect((await res.json()).code).toBe("insufficientScope");
      }
    });
  }

  it("webshop routes are reachable with a webshop key (declared scope passes auth)", async () => {
    auth.mockResolvedValue(record(["webshop:orders"]));
    expect((await requireApiKeyForV1(req(), { scope: "webshop:orders" })).ok).toBe(true);
  });
});
