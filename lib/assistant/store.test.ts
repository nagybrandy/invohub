// db is mocked: a chainable select() whose terminal call resolves to queued rows.
const mockRows: unknown[][] = [];
const mockInsertValues = jest.fn().mockResolvedValue(undefined);

jest.mock("@/db", () => {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "innerJoin"]) chain[m] = () => chain;
  chain.limit = () => Promise.resolve(mockRows.shift() ?? []);
  chain.then = (resolve: (v: unknown) => unknown) => resolve(mockRows.shift() ?? []);
  return {
    db: {
      select: () => chain,
      insert: () => ({ values: (...a: unknown[]) => mockInsertValues(...a) }),
      update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    },
  };
});

import { appendMessages, createConversation, loadHistory, logAction, tokensUsedToday } from "@/lib/assistant/store";

beforeEach(() => {
  mockRows.length = 0;
  mockInsertValues.mockClear();
});

describe("assistant store", () => {
  it("loadHistory returns null for a conversation that is not the account's", async () => {
    mockRows.push([]); // ownership lookup finds nothing
    expect(await loadHistory("c1", "acc-1")).toBeNull();
  });

  it("loadHistory replays only plain user/assistant text, oldest first", async () => {
    mockRows.push([{ id: "c1" }]);
    mockRows.push([
      { role: "assistant", content: "b" },
      { role: "tool", content: "<tool_result>" },
      { role: "assistant", content: "" },
      { role: "user", content: "a" },
    ]);
    expect(await loadHistory("c1", "acc-1")).toEqual([
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
    ]);
  });

  it("createConversation stores the account, the actor and no expiry (kept until deleted)", async () => {
    await createConversation("acc-1", "actor-1");
    const row = mockInsertValues.mock.calls[0][0];
    expect(row).toMatchObject({ userId: "acc-1", actorId: "actor-1" });
    expect(row.expiresAt).toBeNull();
    expect(row.titleSource).toBe("auto");
  });

  it("appendMessages attaches token usage to the final assistant message only", async () => {
    await appendMessages(
      "c1",
      [
        { role: "user", content: "q" },
        { role: "assistant", content: null, tool_calls: [{ id: "1", type: "function", function: { name: "x", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "1", content: "d" },
        { role: "assistant", content: "answer" },
      ],
      { promptTokens: 7, completionTokens: 3 },
    );
    const rows = mockInsertValues.mock.calls[0][0];
    expect(rows.map((r: any) => r.promptTokens)).toEqual([null, null, null, 7]);
    expect(rows[1].toolCalls).toHaveLength(1);
  });

  it("logAction never throws, so auditing cannot break an answer", async () => {
    mockInsertValues.mockRejectedValueOnce(new Error("db down"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      logAction({ userId: "a", tool: "t", level: "read", input: {}, outcome: "ok" }),
    ).resolves.toBeUndefined();
    spy.mockRestore();
  });

  it("tokensUsedToday sums the account's tokens since UTC midnight", async () => {
    mockRows.push([{ total: "1234" }]);
    expect(await tokensUsedToday("acc-1")).toBe(1234);
  });
});
