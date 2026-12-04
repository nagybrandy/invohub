jest.mock("@/db", () => ({ db: {} }));

import { getTool, openAiToolDefinitions, toolRegistry } from "@/lib/assistant/registry";

describe("assistant tool registry (slice 2: read + draft only)", () => {
  it("exposes exactly the read and draft tools", () => {
    expect(toolRegistry.map((t) => t.name).sort()).toEqual([
      "create_invoice_draft",
      "find_partner",
      "find_product",
      "list_invoices",
      "lookup_company",
      "unpaid_summary",
      "update_invoice_draft",
    ]);
  });

  it("only allows the read and draft levels (no write, no confirm)", () => {
    for (const tool of toolRegistry) expect(["read", "draft"]).toContain(tool.level);
    expect(toolRegistry.filter((t) => t.level === "draft").map((t) => t.name).sort()).toEqual([
      "create_invoice_draft",
      "update_invoice_draft",
    ]);
  });

  it("exposes no tool that finalizes, sends, cancels, marks paid, deletes or touches NAV", () => {
    const names = toolRegistry.map((t) => t.name).join(" ");
    expect(names).not.toMatch(/finalize|issue_|send|storno|cancel|mark_paid|delete|submit|nav|request_|set_|upload|upsert|confirm/);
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
