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

// Route sweep: no v1 route outside webshop/ may declare a scope, so a
// restricted webshop key can never reach it. Adding a scope to an existing
// route (or a webshop route without one) fails the build.
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith("+api.ts") ? [p] : [];
  });
}
describe("v1 route sweep", () => {
  const files = walk(join(process.cwd(), "app/api/v1"));
  it("finds routes", () => expect(files.length).toBeGreaterThan(3));
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const isWebshop = f.includes("/v1/webshop/");
    it(`${f.split("/api/v1/")[1]} ${isWebshop ? "declares webshop scope" : "is closed to scoped keys"}`, () => {
      const usesAuth = /requireApiKeyForV1\(/.test(src);
      if (isWebshop) {
        expect(usesAuth).toBe(true);
        expect(src).toMatch(/scope:\s*"webshop:/);
      } else if (usesAuth) {
        expect(src).not.toMatch(/scope:\s*"/);
      }
    });
  }
});
