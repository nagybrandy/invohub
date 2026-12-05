// db is mocked: select resolves queued rows, insert/delete/update record their calls.
const mockRows: unknown[][] = [];
const mockInsertValues = jest.fn().mockResolvedValue(undefined);
const mockDeleteCalls: unknown[] = [];
const mockSetCalls: unknown[] = [];

jest.mock("@/db", () => {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy"]) chain[m] = () => chain;
  chain.limit = () => Promise.resolve(mockRows.shift() ?? []);
  chain.then = (resolve: (v: unknown) => unknown) => resolve(mockRows.shift() ?? []);
  const updateChain: any = {
    where: () => updateChain,
    returning: () => Promise.resolve(mockRows.shift() ?? []),
  };
  return {
    db: {
      select: () => chain,
      insert: () => ({ values: (...a: unknown[]) => mockInsertValues(...a) }),
      delete: () => ({
        where: (...a: unknown[]) => {
          mockDeleteCalls.push(a);
          return Promise.resolve(undefined);
        },
      }),
      update: () => ({
        set: (...a: unknown[]) => {
          mockSetCalls.push(a);
          return updateChain;
        },
      }),
    },
  };
});

import {
  ATTACHMENT_TTL_MS,
  consumeAttachment,
  createAttachment,
  getLiveAttachment,
  MAX_LIVE_ATTACHMENTS,
} from "@/lib/assistant/attachments";
import { createHash } from "crypto";

const DATA_URI = "data:image/png;base64,iVBORw0KGgo=";

beforeEach(() => {
  mockRows.length = 0;
  mockDeleteCalls.length = 0;
  mockSetCalls.length = 0;
  mockInsertValues.mockClear();
});

describe("assistant attachments", () => {
  it("limits: 60 minutes, 5 per account", () => {
    expect(ATTACHMENT_TTL_MS).toBe(60 * 60_000);
    expect(MAX_LIVE_ATTACHMENTS).toBe(5);
  });

  it("createAttachment stores a validated logo for the account with a 60 minute expiry and its sha256", async () => {
    mockRows.push([]); // live rows after insert: none beyond the cap
    const before = Date.now();
    const out = await createAttachment({ userId: "acc-1", conversationId: "c1", mime: "image/png", size: 8, dataUri: DATA_URI });
    const row = mockInsertValues.mock.calls[0][0];
    expect(row).toMatchObject({ userId: "acc-1", conversationId: "c1", mime: "image/png", size: 8, dataUri: DATA_URI });
    expect(row.sha256).toBe(createHash("sha256").update(DATA_URI).digest("hex"));
    expect(row.expiresAt.getTime() - before).toBeGreaterThanOrEqual(ATTACHMENT_TTL_MS - 1000);
    expect(out).toEqual({ id: row.id, mime: "image/png", size: 8 });
  });

  it("deletes the oldest live attachments beyond five", async () => {
    const live = Array.from({ length: 7 }, (_, i) => ({ id: `a${i}` })); // newest first
    mockRows.push(live);
    await createAttachment({ userId: "acc-1", mime: "image/png", size: 8, dataUri: DATA_URI });
    // one delete for the surplus, one sweep of expired rows
    expect(mockDeleteCalls).toHaveLength(2);
  });

  it("getLiveAttachment is scoped by account: a foreign or missing id both read as null", async () => {
    mockRows.push([]);
    expect(await getLiveAttachment("a1", "acc-2")).toBeNull();
  });

  it("getLiveAttachment returns the row when live", async () => {
    mockRows.push([{ id: "a1", userId: "acc-1", mime: "image/png", size: 8, sha256: "x", dataUri: DATA_URI }]);
    expect(await getLiveAttachment("a1", "acc-1")).toMatchObject({ id: "a1", mime: "image/png" });
  });

  it("consumeAttachment is single use", async () => {
    mockRows.push([{ id: "a1" }]);
    expect(await consumeAttachment("a1", "acc-1")).toBe(true);
    mockRows.push([]);
    expect(await consumeAttachment("a1", "acc-1")).toBe(false);
  });
});
