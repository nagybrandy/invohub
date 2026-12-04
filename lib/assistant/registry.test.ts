jest.mock("@/db", () => ({ db: {} }));

import { getTool, openAiToolDefinitions, toolRegistry } from "@/lib/assistant/registry";

describe("assistant tool registry (slice 1: read-only)", () => {
  it("exposes the four read tools", () => {
    expect(toolRegistry.map((t) => t.name).sort()).toEqual([
      "find_partner",
      "list_invoices",
      "lookup_company",
      "unpaid_summary",
    ]);
  });

  it("exposes NO write, draft or confirm tool", () => {
    expect(toolRegistry.every((t) => t.level === "read")).toBe(true);
    const names = toolRegistry.map((t) => t.name).join(" ");
    expect(names).not.toMatch(/create|update|upsert|delete|finalize|issue|send|storno|mark_paid|request_|set_|upload/);
  });

  it("never lets the model supply a user/account id", () => {
    for (const tool of toolRegistry) {
      expect(JSON.stringify(tool.parameters)).not.toMatch(/userId|user_id|accountId|account_id/i);
    }
  });

  it("builds OpenAI definitions that match the registry", () => {
    expect(openAiToolDefinitions().map((d) => d.function.name)).toEqual(toolRegistry.map((t) => t.name));
    expect(getTool("finalize_invoice")).toBeUndefined();
  });

  it("rejects unknown fields and bad types in tool input", () => {
    const list = getTool("list_invoices")!;
    expect(list.parse({ status: "paid", limit: 5 }).ok).toBe(true);
    expect(list.parse({ status: "paid", userId: "someone-else" }).ok).toBe(false);
    expect(list.parse({ status: "bogus" }).ok).toBe(false);
    expect(list.parse({ limit: "5" }).ok).toBe(false);
    expect(list.parse("nope").ok).toBe(false);
    expect(getTool("find_partner")!.parse({}).ok).toBe(false);
  });
});
