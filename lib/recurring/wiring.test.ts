// Schema, permission and id-resolution wiring for the recurring-invoice routes.
import { getTableConfig } from "drizzle-orm/pg-core";
import { recurringInvoiceRun, recurringInvoiceTemplate, schema } from "@/db/schema";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { canPerform } from "@/lib/workspaces/permissions";

describe("db/schema recurring invoices", () => {
  it("registers both tables on the schema object", () => {
    expect(schema.recurringInvoiceTemplate).toBe(recurringInvoiceTemplate);
    expect(schema.recurringInvoiceRun).toBe(recurringInvoiceRun);
  });

  it("has a unique (template_id, period_date) index and the user / due indexes", () => {
    const runIdx = getTableConfig(recurringInvoiceRun).indexes.map((i) => i.config);
    const unique = runIdx.find((i) => i.name === "recurring_run_template_period_unique_idx");
    expect(unique?.unique).toBe(true);
    expect(unique?.columns.map((c) => (c as { name: string }).name)).toEqual(["template_id", "period_date"]);
    expect(runIdx.map((i) => i.name)).toContain("recurring_run_invoice_idx");
    const tplIdx = getTableConfig(recurringInvoiceTemplate).indexes.map((i) => i.config.name);
    expect(tplIdx).toEqual(expect.arrayContaining(["recurring_template_user_idx", "recurring_template_due_idx"]));
  });

  it("keeps the draft's recurring origin when a template is deleted (template_id nullable, SET NULL, invoice_id kept)", () => {
    const cfg = getTableConfig(recurringInvoiceRun);
    expect(cfg.columns.find((c) => c.name === "template_id")?.notNull).toBe(false);
    const fk = cfg.foreignKeys.find((f) => f.reference().columns[0].name === "template_id");
    expect(fk?.onDelete).toBe("set null");
    expect(cfg.columns.find((c) => c.name === "invoice_id")).toBeDefined();
  });
});

describe("canPerform: recurring invoices", () => {
  it("an accountant may write templates; a viewer may only read", () => {
    for (const method of ["POST", "PATCH", "DELETE"]) {
      expect(canPerform("accountant", method, "/api/invoices/recurring")).toBe(true);
      expect(canPerform("viewer", method, "/api/invoices/recurring/t1")).toBe(false);
    }
    expect(canPerform("viewer", "GET", "/api/invoices/recurring")).toBe(true);
    expect(canPerform("viewer", "GET", "/api/invoices/recurring/t1")).toBe(true);
    expect(canPerform("accountant", "POST", "/api/invoices/recurring/t1/missed")).toBe(true);
    expect(canPerform("viewer", "POST", "/api/invoices/recurring/t1/missed")).toBe(false);
  });
});

describe("resolveIdParam: recurring templates", () => {
  it("resolves the template id, not the literal 'recurring' segment", async () => {
    const id = await resolveIdParam(new Request("https://invohub.vercel.app/api/invoices/recurring/tpl-1"), undefined);
    expect(id).toBe("tpl-1");
  });
});
