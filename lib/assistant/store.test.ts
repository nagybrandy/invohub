// db is mocked: a chainable select() whose terminal call resolves to queued rows.
const mockRows: unknown[][] = [];
const mockInsertValues = jest.fn().mockResolvedValue(undefined);
const mockFromTables: string[] = [];

jest.mock("@/db", () => {
  const chain: any = {};
  for (const m of ["where", "orderBy", "innerJoin"]) chain[m] = () => chain;
  chain.from = (table: object) => {
    mockFromTables.push(require("drizzle-orm").getTableName(table));
    return chain;
  };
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

import { track } from "@/lib/analytics/track";
import { appendMessages, countAiMessagesThisMonth, createConversation, loadHistory, logAction, recordUsage, tokensUsedToday } from "@/lib/assistant/store";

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

  it("logAction also records assistant_tool_call with level/outcome only (never input or result)", async () => {
    await logAction({ userId: "a", actorId: "p", tool: "create_invoice_draft", level: "draft", input: { buyer: "Kiss" }, outcome: "ok" });
    expect(track).toHaveBeenLastCalledWith("assistant_tool_call", { userId: "a", actorId: "p" }, { level: "draft", outcome: "ok" });
  });

  it("tokensUsedToday sums the account's tokens since UTC midnight", async () => {
    mockRows.push([{ total: "1234" }]);
    expect(await tokensUsedToday("acc-1")).toBe(1234);
  });

  it("tokensUsedToday reads the usage ledger, not the messages, so deleting a chat cannot reset the budget", async () => {
    mockFromTables.length = 0;
    mockRows.push([{ total: "10" }]);
    await tokensUsedToday("acc-1");
    expect(mockFromTables).toEqual(["assistant_usage"]);
  });

  it("recordUsage writes one ledger row per turn for the account", async () => {
    await recordUsage("acc-1", { promptTokens: 7, completionTokens: 3 });
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ userId: "acc-1", tokens: 10 });
  });

  it("recordUsage books a typed turn as a message and an auto-continue as an event", async () => {
    await recordUsage("acc-1", { promptTokens: 1, completionTokens: 1 });
    await recordUsage("acc-1", { promptTokens: 1, completionTokens: 1 }, "event");
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ kind: "message" });
    expect(mockInsertValues.mock.calls[1][0]).toMatchObject({ kind: "event" });
  });

  it("countAiMessagesThisMonth counts message turns on the usage ledger (deleting a chat cannot reset it)", async () => {
    mockFromTables.length = 0;
    mockRows.push([{ n: "7" }]);
    expect(await countAiMessagesThisMonth("acc-1")).toBe(7);
    expect(mockFromTables).toEqual(["assistant_usage"]);
  });

  it("recordUsage skips an empty turn", async () => {
    await recordUsage("acc-1", { promptTokens: 0, completionTokens: 0 });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
