/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { checkPartnerRateLimit, PARTNER_LIMITS } from "@/lib/partners/rate-limit";

const now = new Date("2026-12-05T10:00:00Z");

function counter(perWindow: Record<string, number> = {}) {
  // Keyed by action:windowSeconds so a test can say "600 in the last day".
  return jest.fn(async (_user: string, action: string, since: Date) => {
    const seconds = Math.round((now.getTime() - since.getTime()) / 1000);
    return perWindow[`${action}:${seconds}`] ?? 0;
  });
}

beforeEach(() => resetRateLimitsForTests());

describe("checkPartnerRateLimit", () => {
  it("documents the limits: search 30/min + 600/day, resolve 20/10min + 100/day", () => {
    expect(PARTNER_LIMITS.search).toEqual([
      { limit: 30, windowMs: 60_000 },
      { limit: 600, windowMs: 86_400_000 },
    ]);
    expect(PARTNER_LIMITS.resolve).toEqual([
      { limit: 20, windowMs: 600_000 },
      { limit: 100, windowMs: 86_400_000 },
    ]);
  });

  it("allows a normal request", async () => {
    const res = await checkPartnerRateLimit("u1", "search", { countAudit: counter(), now });
    expect(res).toEqual({ allowed: true });
  });

  it("blocks request 31 within a minute (in-memory first gate) with a Retry-After", async () => {
    const countAudit = counter();
    for (let i = 0; i < 30; i++) {
      expect((await checkPartnerRateLimit("u1", "search", { countAudit })).allowed).toBe(true);
    }
    const blocked = await checkPartnerRateLimit("u1", "search", { countAudit });
    expect(blocked.allowed).toBe(false);
    expect(blocked.allowed === false && blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("counts per account: another account is unaffected", async () => {
    const countAudit = counter();
    for (let i = 0; i < 31; i++) await checkPartnerRateLimit("u1", "search", { countAudit });
    expect((await checkPartnerRateLimit("u2", "search", { countAudit })).allowed).toBe(true);
  });

  it("enforces the limit of record across simulated instances (audit-table count), not just in memory", async () => {
    const countAudit = counter({ "search:60": 30 });
    const res = await checkPartnerRateLimit("u1", "search", { countAudit, now });
    expect(res).toEqual({ allowed: false, retryAfterSeconds: 60 });
    expect(countAudit).toHaveBeenCalledWith("u1", "search", new Date(now.getTime() - 60_000));
  });

  it("enforces the daily search cap", async () => {
    const res = await checkPartnerRateLimit("u1", "search", { countAudit: counter({ "search:86400": 600 }), now });
    expect(res.allowed).toBe(false);
    expect(res.allowed === false && res.retryAfterSeconds).toBe(86_400);
  });

  it("resolve: 20 per 10 minutes, counted on resolve rows", async () => {
    const res = await checkPartnerRateLimit("u1", "resolve", { countAudit: counter({ "resolve:600": 20 }), now });
    expect(res).toEqual({ allowed: false, retryAfterSeconds: 600 });
  });

  it("an audit read failure fails closed (rejects)", async () => {
    await expect(
      checkPartnerRateLimit("u1", "search", { countAudit: jest.fn().mockRejectedValue(new Error("db")), now })
    ).rejects.toThrow("db");
  });
});
