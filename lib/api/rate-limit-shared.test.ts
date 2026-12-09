// lib/api/rate-limit-shared.test.ts
const mockReturning = jest.fn();
const mockOnConflictDoUpdate = jest.fn(() => ({ returning: mockReturning }));
const mockValues = jest.fn(() => ({ onConflictDoUpdate: mockOnConflictDoUpdate }));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockDeleteWhere = jest.fn(() => Promise.resolve());
const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));

jest.mock("@/db", () => ({
  db: {
    insert: (...args: unknown[]) => (mockInsert as (...a: unknown[]) => unknown)(...args),
    delete: (...args: unknown[]) => (mockDelete as (...a: unknown[]) => unknown)(...args),
  },
}));
jest.mock("@/lib/monitoring/report-error", () => ({ reportError: jest.fn() }));

import { rateLimitBucket } from "@/db/schema";
import { checkRateLimit, resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { reportError } from "@/lib/monitoring/report-error";

const mockReport = reportError as jest.MockedFunction<typeof reportError>;
const WINDOW = 60_000;
const NOW = Date.UTC(2026, 11, 6, 12, 0, 20); // 20s into a minute window

describe("checkRateLimitShared", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    jest.spyOn(Math, "random").mockReturnValue(0.5); // no cleanup by default
    resetRateLimitsForTests();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("allows while count <= limit", async () => {
    mockReturning.mockResolvedValue([{ count: 3 }]);
    const result = await checkRateLimitShared("k", 3, WINDOW);
    expect(result).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });

  it("blocks over the limit with retryAfterSeconds until the window end", async () => {
    mockReturning.mockResolvedValue([{ count: 4 }]);
    const result = await checkRateLimitShared("k", 3, WINDOW);
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBe(40); // window ends at :00, now is :20
  });

  it("rolls over to a new window start", async () => {
    mockReturning.mockResolvedValue([{ count: 1 }]);
    await checkRateLimitShared("k", 3, WINDOW);
    jest.setSystemTime(NOW + WINDOW);
    await checkRateLimitShared("k", 3, WINDOW);

    const first = (mockValues.mock.calls[0] as unknown[])[0] as { windowStart: Date; expiresAt: Date };
    const second = (mockValues.mock.calls[1] as unknown[])[0] as { windowStart: Date };
    expect(first.windowStart.getTime()).toBe(Date.UTC(2026, 11, 6, 12, 0, 0));
    expect(second.windowStart.getTime()).toBe(Date.UTC(2026, 11, 6, 12, 1, 0));
    expect(first.expiresAt.getTime()).toBeGreaterThanOrEqual(first.windowStart.getTime() + WINDOW);
  });

  it("isolates keys", async () => {
    mockReturning.mockResolvedValue([{ count: 1 }]);
    await checkRateLimitShared("a", 3, WINDOW);
    await checkRateLimitShared("b", 3, WINDOW);
    const keys = mockValues.mock.calls.map((c) => ((c as unknown[])[0] as { key: string }).key);
    expect(keys).toEqual(["a", "b"]);
  });

  it("issues ONE atomic upsert: insert ... onConflictDoUpdate ... returning", async () => {
    mockReturning.mockResolvedValue([{ count: 1 }]);
    await checkRateLimitShared("k", 3, WINDOW);

    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockInsert).toHaveBeenCalledWith(rateLimitBucket);
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ key: "k", count: 1, windowStart: expect.any(Date), expiresAt: expect.any(Date) })
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalledTimes(1);
    const arg = (mockOnConflictDoUpdate.mock.calls[0] as unknown[])[0] as {
      target: unknown[];
      set: { count: unknown };
    };
    expect(arg.target).toEqual([rateLimitBucket.key, rateLimitBucket.windowStart]);
    expect(Object.keys(arg.set)).toEqual(["count"]);
    expect(mockReturning).toHaveBeenCalledWith({ count: rateLimitBucket.count });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("occasionally deletes expired rows", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.001);
    mockReturning.mockResolvedValue([{ count: 1 }]);
    await checkRateLimitShared("k", 3, WINDOW);
    expect(mockDelete).toHaveBeenCalledWith(rateLimitBucket);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });

  it("a failing cleanup never affects the result", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.001);
    mockReturning.mockResolvedValue([{ count: 1 }]);
    mockDeleteWhere.mockRejectedValueOnce(new Error("cleanup boom"));
    await expect(checkRateLimitShared("k", 3, WINDOW)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });

  it("falls back to the in-memory limiter and reports when the DB throws", async () => {
    mockReturning.mockRejectedValue(new Error("neon down"));
    const first = await checkRateLimitShared("fb", 1, WINDOW);
    const second = await checkRateLimitShared("fb", 1, WINDOW);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false);
    expect(mockReport).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ source: "rate-limit:shared" })
    );
    // the same memory bucket the sync limiter uses
    expect(checkRateLimit("fb", 1, WINDOW).allowed).toBe(false);
  });

  it("falls back to memory when the DB call times out", async () => {
    jest.useRealTimers();
    mockReturning.mockReturnValue(new Promise(() => {})); // never resolves
    const result = await checkRateLimitShared("slow", 1, WINDOW, { timeoutMs: 20 });
    expect(result.allowed).toBe(true);
    expect(mockReport).toHaveBeenCalled();
    const again = await checkRateLimitShared("slow", 1, WINDOW, { timeoutMs: 20 });
    expect(again.allowed).toBe(false);
  });

  it("falls back when the upsert returns no row", async () => {
    mockReturning.mockResolvedValue([]);
    const result = await checkRateLimitShared("empty", 1, WINDOW);
    expect(result.allowed).toBe(true);
    expect(mockReport).toHaveBeenCalled();
  });
});
