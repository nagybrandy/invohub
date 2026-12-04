// lib/navigation.test.ts
import { routes } from "@/lib/navigation";

describe("routes", () => {
  it("builds invoice detail path", () => {
    expect(routes.invoiceDetail("abc")).toBe("/invoices/abc");
  });

  it("builds invoice edit path", () => {
    expect(routes.invoiceEdit("xyz")).toBe("/invoices/xyz/edit");
  });

  it("builds an invoice edit path with a focus param (AC6.2)", () => {
    expect(routes.invoiceEdit("xyz", { focus: "exchangeRate" })).toBe(
      "/invoices/xyz/edit?focus=exchangeRate"
    );
  });

  it("exposes static app routes", () => {
    expect(routes.invoices).toBe("/invoices");
    expect(routes.settingsCompany).toBe("/settings/company");
    expect(routes.settingsBilling).toBe("/settings/billing");
    expect(routes.settingsAccess).toBe("/settings/access");
    expect(routes.invite).toBe("/invite");
    expect(routes.receipts).toBe("/receipts");
    expect(routes.dataExport).toBe("/export");
    expect(routes.bulkUpload).toBe("/bulk");
    expect(routes.admin).toBe("/admin");
  });

  it("exposes the settings routes the redesign adds (appearance, NAV)", () => {
    expect(routes.settingsAppearance).toBe("/settings/appearance");
    expect(routes.settingsNav).toBe("/settings/nav");
    expect(routes.settingsApiKeys).toBe("/settings/api-keys");
  });

  it("exposes every required public legal route", () => {
    expect(routes.terms).toBe("/aszf");
    expect(routes.privacy).toBe("/adatkezeles");
    expect(routes.cookies).toBe("/cookie-tajekoztato");
    expect(routes.imprint).toBe("/impresszum");
  });

  it("exposes the public developer docs route", () => {
    expect(routes.developers).toBe("/developers");
  });

  it("exposes blog index and article routes", () => {
    expect(routes.blog).toBe("/blog");
    expect(routes.blogPost("magyar-szamlazas-alapok")).toBe(
      "/blog/magyar-szamlazas-alapok",
    );
  });

  it("builds client and product edit paths", () => {
    expect(routes.clientEdit("c1")).toBe("/clients/c1/edit");
    expect(routes.productEdit("p1")).toBe("/products/p1/edit");
  });

  it("builds receipt detail path", () => {
    expect(routes.receiptDetail("r1")).toBe("/receipts/r1");
  });

  it("exposes onboarding route", () => {
    expect(routes.onboarding).toBe("/onboarding");
  });

  it("exposes new receipt route", () => {
    expect(routes.newReceipt).toBe("/receipts/new");
  });
});

describe("routes.invoicesForClient", () => {
  it("opens the invoice list pre-searched for the partner's name", () => {
    expect(routes.invoicesForClient("Fresh Market Kft.")).toEqual({
      pathname: "/invoices",
      params: { search: "Fresh Market Kft." },
    });
  });
});

describe("password reset routes", () => {
  it("are public top-level screens", () => {
    expect(routes.forgotPassword).toBe("/forgot-password");
    expect(routes.resetPassword).toBe("/reset-password");
  });
});

describe("recurring invoice routes", () => {
  it("lists templates under Számlák", () => {
    expect(routes.recurringInvoices).toBe("/invoices/recurring");
  });
  it("creates a template from an invoice via a query param", () => {
    expect(routes.newRecurringInvoice("inv-1")).toEqual({
      pathname: "/invoices/recurring/new",
      params: { invoiceId: "inv-1" },
    });
  });
  it("edits one template", () => {
    expect(routes.recurringInvoiceEdit("tpl-1")).toBe("/invoices/recurring/tpl-1");
  });
});
