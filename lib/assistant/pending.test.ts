// db is mocked. `update().returning()` resolves to the queued claim result.
const mockRows: unknown[][] = [];
const mockInsertValues = jest.fn().mockResolvedValue(undefined);
const mockSet = jest.fn();

jest.mock("@/db", () => {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy"]) chain[m] = () => chain;
  chain.limit = () => Promise.resolve(mockRows.shift() ?? []);
  const updateChain: any = {
    where: () => updateChain,
    returning: () => Promise.resolve(mockRows.shift() ?? []),
    then: (resolve: (v: unknown) => unknown) => resolve(undefined),
  };
  return {
    db: {
      select: () => chain,
      insert: () => ({ values: (...a: unknown[]) => mockInsertValues(...a) }),
      update: () => ({
        set: (...a: unknown[]) => {
          mockSet(...a);
          return updateChain;
        },
      }),
    },
  };
});

import {
  canonicalJson,
  claimContinue,
  claimPendingAction,
  computeContentHash,
  createPendingAction,
  getPendingAction,
  PENDING_TTL_MS,
  setPendingStatus,
} from "@/lib/assistant/pending";

beforeEach(() => {
  mockRows.length = 0;
  mockInsertValues.mockClear();
  mockSet.mockClear();
});

describe("canonicalJson / contentHash", () => {
  it("is independent of key order, at any depth", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 1, x: 2 }], c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: [1, { x: 2, y: 1 }] }, b: 1 }),
    );
  });

  it("changes when the input OR the target's current state changes", () => {
    const base = computeContentHash("issue_invoice", { id: "i1" }, { updatedAt: "t1", status: "draft" });
    expect(computeContentHash("issue_invoice", { id: "i1" }, { status: "draft", updatedAt: "t1" })).toBe(base);
    expect(computeContentHash("issue_invoice", { id: "i1" }, { updatedAt: "t2", status: "draft" })).not.toBe(base);
    expect(computeContentHash("issue_invoice", { id: "i2" }, { updatedAt: "t1", status: "draft" })).not.toBe(base);
    expect(computeContentHash("storno_invoice", { id: "i1" }, { updatedAt: "t1", status: "draft" })).not.toBe(base);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("createPendingAction", () => {
  it("stores the tool, resolved input, hash, a 10 minute expiry and status pending", async () => {
    const before = Date.now();
    const out = await createPendingAction({
      conversationId: "conv-1",
      userId: "acc-1",
      tool: "issue_invoice",
      input: { id: "i1" },
      state: { status: "draft" },
    });
    const row = mockInsertValues.mock.calls[0][0];
    expect(row).toMatchObject({
      id: out.id,
      conversationId: "conv-1",
      userId: "acc-1",
      tool: "issue_invoice",
      input: { id: "i1" },
      status: "pending",
      contentHash: computeContentHash("issue_invoice", { id: "i1" }, { status: "draft" }),
    });
    expect(PENDING_TTL_MS).toBe(10 * 60_000);
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + PENDING_TTL_MS);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + PENDING_TTL_MS);
    expect(out.expiresAt).toBe(row.expiresAt.toISOString());
  });
});

describe("store helpers", () => {
  it("getPendingAction returns null when the row is not this account's", async () => {
    mockRows.push([]);
    expect(await getPendingAction("p1", "acc-1")).toBeNull();
  });

  it("claimPendingAction is true only when exactly one pending, unexpired row was claimed", async () => {
    mockRows.push([{ id: "p1" }]);
    expect(await claimPendingAction("p1", "acc-1", new Date())).toBe(true);
    expect(mockSet.mock.calls[0][0]).toMatchObject({ status: "executing" });
    mockRows.push([]); // second attempt: nothing left to claim
    expect(await claimPendingAction("p1", "acc-1", new Date())).toBe(false);
  });

  it("claimContinue moves confirmed -> continued once and returns the row; a second claim gets null", async () => {
    mockRows.push([{ id: "p1", tool: "issue_invoice" }]);
    expect(await claimContinue("p1", "acc-1", "c1", new Date())).toMatchObject({ id: "p1" });
    expect(mockSet.mock.calls[0][0]).toEqual({ status: "continued" });
    mockRows.push([]);
    expect(await claimContinue("p1", "acc-1", "c1", new Date())).toBeNull();
  });

  it("setPendingStatus records the status and resolution time", async () => {
    await setPendingStatus("p1", "confirmed");
    expect(mockSet.mock.calls[0][0]).toMatchObject({ status: "confirmed" });
    expect(mockSet.mock.calls[0][0].resolvedAt).toBeInstanceOf(Date);
  });
});
