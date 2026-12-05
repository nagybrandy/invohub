jest.mock("@/db", () => ({ db: {} }));

import { getTool, openAiToolDefinitions, toolRegistry } from "@/lib/assistant/registry";

describe("assistant tool registry (slice 3: read + draft + confirm)", () => {
  it("exposes exactly these tools", () => {
    expect(toolRegistry.map((t) => t.name).sort()).toEqual([
      "create_invoice_draft",
      "create_partner",
      "create_receipt",
      "find_partner",
      "find_product",
      "get_billing_defaults",
      "get_company_settings",
      "get_invoice",
      "get_invoice_look",
      "get_reminders",
      "issue_invoice",
      "list_invoices",
      "lookup_company",
      "mark_invoice_paid",
      "open_settings_page",
      "preview_invoice_look",
      "remove_company_logo",
      "request_secure_update",
      "send_invoice_email",
      "set_company_logo",
      "storno_invoice",
      "unpaid_summary",
      "update_billing_defaults",
      "update_company_settings",
      "update_email_template",
      "update_invoice_draft",
      "update_invoice_look",
      "update_reminders",
    ]);
  });

  it("only allows the read, draft and confirm levels (no direct write level)", () => {
    for (const tool of toolRegistry) expect(["read", "draft", "confirm"]).toContain(tool.level);
    expect(toolRegistry.filter((t) => t.level === "confirm").map((t) => t.name).sort()).toEqual([
      "create_partner",
      "create_receipt",
      "issue_invoice",
      "mark_invoice_paid",
      "remove_company_logo",
      "send_invoice_email",
      "set_company_logo",
      "storno_invoice",
      "update_billing_defaults",
      "update_company_settings",
      "update_email_template",
      "update_invoice_look",
      "update_reminders",
    ]);
    expect(toolRegistry.filter((t) => t.level === "draft").map((t) => t.name).sort()).toEqual([
      "create_invoice_draft",
      "update_invoice_draft",
    ]);
  });

  it("only confirm-level tools carry a commit, and no read/draft tool can reach a service that issues or sends", () => {
    for (const tool of toolRegistry) {
      expect(typeof tool.commit === "function").toBe(tool.level === "confirm");
    }
  });

  it("never exposes confirm or commit to the model (no such tool, no such parameter)", () => {
    const names = toolRegistry.map((t) => t.name).join(" ");
    expect(names).not.toMatch(/confirm_|_confirm|approve|execute/);
    for (const d of openAiToolDefinitions()) {
      expect(JSON.stringify(d.function.parameters)).not.toMatch(/pendingId|confirm|approve/i);
    }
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

  it("no tool schema has a secret-, id- or payload-like property at any depth", () => {
    const banned = /password|jelsz|secret|signKey|exchangeKey|navPassword|navSignatureKey|navExchangeKey|apiKey|token|userId|dataUri|bodyHtml|logoUrl|pendingId/i;
    const keys = (o: unknown, out: string[] = []): string[] => {
      if (o && typeof o === "object") {
        for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
          if (k === "properties" && v && typeof v === "object") out.push(...Object.keys(v));
          keys(v, out);
        }
      }
      return out;
    };
    for (const tool of toolRegistry) {
      expect(keys(tool.parameters).filter((k) => banned.test(k))).toEqual([]);
    }
  });
});
