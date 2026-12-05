// Conversation list / read / rename / delete: every query must carry the
// account (userId) and the actor in its WHERE clause. drizzle's operators are
// replaced by recorders so the test can read the conditions back.
const mockRows: unknown[][] = [];
const calls: { op: string; where?: unknown; values?: unknown; table?: string }[] = [];

jest.mock("drizzle-orm", () => {
  const actual = jest.requireActual("drizzle-orm");
  return {
    ...actual,
    and: (...a: unknown[]) => ({ and: a.filter(Boolean) }),
    or: (...a: unknown[]) => ({ or: a }),
    eq: (c: { name: string }, v: unknown) => ({ eq: [c.name, v] }),
    isNull: (c: { name: string }) => ({ isNull: c.name }),
    gt: (c: { name: string }, v: unknown) => ({ gt: [c.name, v] }),
    lt: (c: { name: string }, v: unknown) => ({ lt: [c.name, v] }),
    desc: (c: unknown) => c,
    asc: (c: unknown) => c,
  };
});

jest.mock("@/db", () => {
  const chain: any = {};
  for (const m of ["from", "orderBy", "innerJoin"]) chain[m] = () => chain;
  chain.where = (w: unknown) => {
    calls.push({ op: "select", where: w });
    return chain;
  };
  chain.limit = () => Promise.resolve(mockRows.shift() ?? []);
  chain.then = (resolve: (v: unknown) => unknown) => resolve(mockRows.shift() ?? []);
  return {
    db: {
      select: () => chain,
      insert: () => ({ values: () => Promise.resolve() }),
      update: () => ({
        set: (values: unknown) => ({
          where: (w: unknown) => {
            calls.push({ op: "update", where: w, values });
            return { returning: () => Promise.resolve(mockRows.shift() ?? []), then: (r: any) => r(undefined) };
          },
        }),
      }),
      delete: () => ({
        where: (w: unknown) => {
          calls.push({ op: "delete", where: w });
          return { returning: () => Promise.resolve(mockRows.shift() ?? []), then: (r: any) => r(undefined) };
        },
      }),
    },
  };
});

import {
  deleteConversation,
  getConversation,
  listConversations,
  purgeOldAuditLog,
  renameConversation,
} from "@/lib/assistant/store";

const flat = (v: unknown) => JSON.stringify(v);

beforeEach(() => {
  mockRows.length = 0;
  calls.length = 0;
});

describe("conversation store: per-account and per-actor isolation", () => {
  it("listConversations filters by user id and actor id", async () => {
    mockRows.push([{ id: "c1", title: "Egy", updatedAt: new Date() }]);
    const rows = await listConversations("acc-1", "actor-9");
    expect(rows).toHaveLength(1);
    expect(flat(calls[0].where)).toContain('"eq":["user_id","acc-1"]');
    expect(flat(calls[0].where)).toContain('"eq":["actor_id","actor-9"]');
  });

  it("listConversations for the owner (no actor) only matches rows without an actor", async () => {
    mockRows.push([]);
    await listConversations("acc-1", undefined);
    expect(flat(calls[0].where)).toContain('"isNull":"actor_id"');
  });

  it("getConversation returns null when the id is not this account's", async () => {
    mockRows.push([]);
    expect(await getConversation("c-foreign", "acc-1", undefined)).toBeNull();
    expect(flat(calls[0].where)).toContain('"eq":["id","c-foreign"]');
    expect(flat(calls[0].where)).toContain('"eq":["user_id","acc-1"]');
  });

  it("getConversation returns only user and assistant rows with their ui payload", async () => {
    mockRows.push([{ id: "c1", title: "T" }]);
    mockRows.push([
      { role: "user", content: "hi", ui: null, createdAt: new Date(1) },
      { role: "tool", content: "<tool_result>", ui: null, createdAt: new Date(2) },
      { role: "assistant", content: "", ui: null, createdAt: new Date(3) },
      { role: "assistant", content: "hello", ui: { sources: [] }, createdAt: new Date(4) },
    ]);
    const conv = await getConversation("c1", "acc-1", undefined);
    expect(conv?.messages.map((m) => m.content)).toEqual(["hi", "hello"]);
    expect(conv?.messages[1].ui).toEqual({ sources: [] });
  });

  it("getConversation reports the stored status of each pending action (pending, confirmed, cancelled, or expired by time)", async () => {
    mockRows.push([{ id: "c1", title: "T" }]);
    mockRows.push([]);
    mockRows.push([
      { id: "p1", status: "pending", expiresAt: new Date(Date.now() + 60_000) },
      { id: "p2", status: "pending", expiresAt: new Date(Date.now() - 60_000) },
      { id: "p3", status: "confirmed", expiresAt: new Date(Date.now() + 60_000) },
      { id: "p4", status: "cancelled", expiresAt: new Date(Date.now() + 60_000) },
    ]);
    const conv = await getConversation("c1", "acc-1", undefined);
    expect(conv?.pending).toEqual({ p1: "pending", p2: "expired", p3: "confirmed", p4: "cancelled" });
  });

  it("renameConversation scopes the update by user and actor and marks the title as user-set", async () => {
    mockRows.push([{ id: "c1" }]);
    expect(await renameConversation("c1", "acc-1", "actor-9", "  Új név  ")).toBe(true);
    const update = calls.find((c) => c.op === "update")!;
    expect(update.values).toMatchObject({ title: "Új név", titleSource: "user" });
    expect(flat(update.where)).toContain('"eq":["user_id","acc-1"]');
    expect(flat(update.where)).toContain('"eq":["actor_id","actor-9"]');
  });

  it("renameConversation returns false for a foreign id", async () => {
    mockRows.push([]);
    expect(await renameConversation("c-foreign", "acc-1", undefined, "x")).toBe(false);
  });

  it("deleteConversation checks ownership first and touches nothing else for a foreign id", async () => {
    mockRows.push([]); // ownership lookup finds nothing
    expect(await deleteConversation("c-foreign", "acc-1", undefined)).toBe(false);
    expect(calls.filter((c) => c.op !== "select")).toHaveLength(0);
  });

  it("deleteConversation scrubs the audit rows to metadata, removes attachments and the chat", async () => {
    mockRows.push([{ id: "c1" }]);
    expect(await deleteConversation("c1", "acc-1", undefined)).toBe(true);
    const ops = calls.map((c) => c.op);
    expect(ops).toEqual(["select", "update", "delete", "delete"]);
    // The token ledger is never touched by a delete.
    expect(JSON.stringify(calls)).not.toContain("usage");
    expect(calls[1].values).toEqual({ input: null, result: null });
    expect(flat(calls[1].where)).toContain('"eq":["conversation_id","c1"]');
  });

  it("purgeOldAuditLog deletes only audit rows older than 90 days", async () => {
    const now = new Date("2026-12-05T00:00:00Z");
    await purgeOldAuditLog(now);
    const del = calls.find((c) => c.op === "delete")!;
    const [, cutoff] = JSON.parse(flat(del.where)).lt;
    expect(new Date(cutoff).getTime()).toBe(now.getTime() - 90 * 86_400_000);
  });
});
