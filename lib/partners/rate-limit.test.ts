/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api/rate-limit-shared", () => ({
  // Default: behave like the memory limiter (no DB in unit tests).
  checkRateLimitShared: jest.fn(async (...args: [string, number, number]) =>
    jest.requireActual("@/lib/api/rate-limit").checkRateLimit(...args)
  ),
}));
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { checkPartnerRateLimit, PARTNER_LIMITS } from "@/lib/partners/rate-limit";

const now = new Date("2026-12-05T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

/** A fake audit table: stats() counts rows per action in the window; record() adds a row. */
function fakeAudit(initial: { action: string; at: Date }[] = []) {
  const rows = [...initial];
  const stats = jest.fn(async (_u: string, action: string, since: Date) => {
    const inWindow = rows.filter((r) => r.action === action && r.at >= since).sort((a, b) => a.at.getTime() - b.at.getTime());
    return { count: inWindow.length, oldest: inWindow[0]?.at ?? null };
  });
  const record = jest.fn(async (entry: { action: string }) => {
    rows.push({ action: entry.action, at: now });
    return `id-${rows.length}`;
  });
  return { rows, stats, record };
}

beforeEach(() => resetRateLimitsForTests());

describe("checkPartnerRateLimit (insert-then-count)", () => {
  it("first gate is the SHARED limiter (per account, per kind, first window); blocked writes no row", async () => {
    (checkRateLimitShared as jest.Mock).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 0 });
    const audit = fakeAudit();
    const res = await checkPartnerRateLimit("u1", "resolve", { entry: {}, ...audit, now });
    expect(checkRateLimitShared).toHaveBeenCalledWith("partners:resolve:u1", 20, 600_000);
    expect(res).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(audit.record).not.toHaveBeenCalled();
  });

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

  it("allows a request: inserts its attempt row first and returns its id", async () => {
    const audit = fakeAudit();
    const res = await checkPartnerRateLimit("u1", "search", { entry: { query: "duna" }, ...audit, now });
    expect(res).toEqual({ allowed: true, auditId: "id-1" });
    expect(audit.record).toHaveBeenCalledWith({ viewerUserId: "u1", action: "search", query: "duna" });
  });

  it("blocks in memory after 30 calls and writes no rows for blocked calls", async () => {
    const audit = fakeAudit();
    for (let i = 0; i < 30; i++) await checkPartnerRateLimit("u1", "search", { entry: {}, ...audit });
    const before = audit.record.mock.calls.length;
    const blocked = await checkPartnerRateLimit("u1", "search", { entry: {}, ...audit });
    expect(blocked.allowed).toBe(false);
    expect(audit.record.mock.calls.length).toBe(before);
  });

  it("rejects when the audit count already is at the limit (across instances) without inserting a search row", async () => {
    const audit = fakeAudit(Array.from({ length: 30 }, (_, i) => ({ action: "search", at: ago(50_000 - i) })));
    const res = await checkPartnerRateLimit("u1", "search", { entry: { query: "x" }, ...audit, now });
    expect(res.allowed).toBe(false);
    expect(audit.rows.filter((r) => r.action === "search")).toHaveLength(30);
  });

  it("closes the race: requests that all passed the pre-check are caught by the count that includes their own row", async () => {
    // 29 rows exist. Every pre-check (count before inserting) sees 29 and passes;
    // the post-insert count then lets only one of three concurrent requests through.
    const audit = fakeAudit(Array.from({ length: 29 }, () => ({ action: "search", at: ago(10_000) })));
    const real = audit.stats.getMockImplementation()!;
    let preChecks = 0;
    audit.stats.mockImplementation(async (u, a, s) => {
      if (a === "search" && preChecks < 3 && s.getTime() === ago(60_000).getTime()) {
        preChecks++;
        return { count: 29, oldest: ago(10_000) };
      }
      return real(u, a, s);
    });
    const results = await Promise.all(
      [1, 2, 3].map((i) => checkPartnerRateLimit("u1", "search", { entry: { query: `q${i}` }, ...audit, now }))
    );
    expect(results.filter((r) => r.allowed).length).toBeLessThanOrEqual(1); // never more than the one slot left
  });

  it("enforces the daily search cap", async () => {
    const audit = fakeAudit(Array.from({ length: 600 }, () => ({ action: "search", at: ago(3_600_000) })));
    expect((await checkPartnerRateLimit("u1", "search", { entry: {}, ...audit, now })).allowed).toBe(false);
  });

  it("computes Retry-After from the oldest counted row: oldest + window - now, minimum 1", async () => {
    const a = fakeAudit(Array.from({ length: 30 }, () => ({ action: "search", at: ago(50_000) })));
    expect(await checkPartnerRateLimit("u1", "search", { entry: {}, ...a, now })).toEqual({ allowed: false, retryAfterSeconds: 10 });

    const b = fakeAudit(Array.from({ length: 30 }, () => ({ action: "search", at: ago(59_999) })));
    expect(await checkPartnerRateLimit("u1", "search", { entry: {}, ...b, now })).toEqual({ allowed: false, retryAfterSeconds: 1 });

    const day = fakeAudit(Array.from({ length: 600 }, () => ({ action: "search", at: ago(80_000_000) })));
    expect(await checkPartnerRateLimit("u1", "search", { entry: {}, ...day, now })).toEqual({ allowed: false, retryAfterSeconds: 6400 });
  });

  it("writes at most one rate_limited row per user per window", async () => {
    const audit = fakeAudit(Array.from({ length: 30 }, () => ({ action: "search", at: ago(10_000) })));
    for (const q of ["a", "b", "c"]) await checkPartnerRateLimit("u1", "search", { entry: { query: q }, ...audit, now });
    expect(audit.rows.filter((r) => r.action === "rate_limited")).toHaveLength(1);
  });

  it("resolve: 20 per 10 minutes, counted on resolve rows; its attempt row carries the target", async () => {
    const audit = fakeAudit();
    await checkPartnerRateLimit("u1", "resolve", { entry: { source: "nav", targetTaxBase: "12345678" }, ...audit, now });
    expect(audit.record).toHaveBeenCalledWith({ viewerUserId: "u1", action: "resolve", source: "nav", targetTaxBase: "12345678" });
    const full = fakeAudit(Array.from({ length: 20 }, () => ({ action: "resolve", at: ago(300_000) })));
    expect(await checkPartnerRateLimit("u1", "resolve", { entry: {}, ...full, now })).toEqual({ allowed: false, retryAfterSeconds: 300 });
  });

  it("an audit failure rejects (fails closed)", async () => {
    await expect(
      checkPartnerRateLimit("u1", "search", { entry: {}, stats: jest.fn().mockRejectedValue(new Error("db")), record: jest.fn(), now })
    ).rejects.toThrow("db");
  });
});
