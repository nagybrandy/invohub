// lib/navigation.test.ts
import { routes } from "@/lib/navigation";

describe("routes", () => {
  it("has the AI-beszélgetések full page", () => {
    expect(routes.assistant).toBe("/assistant");
  });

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
    expect(routes.settingsSubscription).toBe("/settings/subscription");
    expect(routes.settingsSubscriptionPlans("yearly")).toEqual({ pathname: "/settings/subscription", params: { interval: "yearly" } });
    expect(routes.invite).toBe("/invite");
    expect(routes.receipts).toBe("/receipts");
    expect(routes.dataExport).toBe("/export");
    expect(routes.bulkUpload).toBe("/bulk");
    expect(routes.admin).toBe("/admin");
    expect(routes.adminAnalytics).toBe("/admin/analytics");
    expect(routes.adminUserActivity("u1")).toEqual({ pathname: "/admin/users/[id]", params: { id: "u1" } });
  });

  it("builds the recurring-invoices routes under Számlák", () => {
    expect(routes.recurringInvoices).toBe("/invoices/recurring");
    expect(routes.recurringMissed("t1")).toEqual({ pathname: "/invoices/recurring", params: { missed: "t1" } });
  });

  it("puts incoming (supplier) invoices under Számlák", () => {
    expect(routes.invoicesIncoming).toBe("/invoices/incoming");
  });

  it("builds the bank statement routes under Számlák", () => {
    expect(routes.bankStatement).toBe("/invoices/bank");
    expect(routes.bankReview).toBe("/invoices/bank/review");
    expect(routes.bankTransaction("t1")).toBe("/invoices/bank/t1");
  });

  it("exposes the settings routes the redesign adds (appearance, NAV)", () => {
    expect(routes.settingsAppearance).toBe("/settings/appearance");
    expect(routes.settingsNav).toBe("/settings/nav");
    expect(routes.settingsData).toBe("/settings/data");
    expect(routes.settingsApiKeys).toBe("/settings/api-keys");
    expect(routes.settingsAccount).toBe("/settings/account");
  });

  it("exposes the webshop routes (settings + invoices review list)", () => {
    expect(routes.settingsWebshop).toBe("/settings/webshop");
    expect(routes.settingsPayments).toBe("/settings/payments");
    expect(routes.invoicesWebshopReview).toBe("/invoices/webshop");
  });

  it("exposes every required public legal route", () => {
    expect(routes.pricing).toBe("/arak");
    expect(routes.register).toEqual({ pathname: "/login", params: { mode: "signup" } });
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

describe("help centre routes", () => {
  it("exposes the help landing page", () => {
    expect(routes.help).toBe("/help");
  });

  it("builds a video route, optionally with a timestamp and a query", () => {
    expect(routes.helpVideo("sztorno-szamla")).toBe("/help/sztorno-szamla");
    expect(routes.helpVideo("sztorno-szamla", { t: 95 })).toEqual({
      pathname: "/help/[slug]",
      params: { slug: "sztorno-szamla", t: "95" },
    });
    expect(routes.helpVideo("devizas-szamla", { t: 55, q: "árfolyam" })).toEqual({
      pathname: "/help/[slug]",
      params: { slug: "devizas-szamla", t: "55", q: "árfolyam" },
    });
  });

  it("builds a search route", () => {
    expect(routes.helpSearch("sztorno")).toEqual({ pathname: "/help", params: { q: "sztorno" } });
  });
});
