const mockCompany = jest.fn();
const mockUpsertCompany = jest.fn();
const mockCreatePending = jest.fn();
const mockFindByTax = jest.fn();
const mockFindByName = jest.fn();
const mockCreateClient = jest.fn();
const mockSearch = jest.fn();
const mockGetTemplate = jest.fn();
const mockUpdateTemplate = jest.fn();
const mockSchedule = jest.fn();
const mockUpsertSchedule = jest.fn();
const mockLiveAtt = jest.fn();
const mockConsume = jest.fn();
const mockSetLogo = jest.fn();
const mockGetLogo = jest.fn();
const mockPdfTemplate = jest.fn();
const mockUpsertPdf = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: (...a: unknown[]) => mockCompany(...a),
  upsertCompany: (...a: unknown[]) => mockUpsertCompany(...a),
  resolveInvoiceEmailRecipients: jest.fn(),
}));
jest.mock("@/lib/assistant/pending", () => ({
  ...jest.requireActual("@/lib/assistant/pending"),
  createPendingAction: (...a: unknown[]) => mockCreatePending(...a),
}));
jest.mock("@/lib/clients/service", () => ({
  getClientById: jest.fn(),
  listClients: jest.fn(),
  findClientByTaxNumber: (...a: unknown[]) => mockFindByTax(...a),
  findClientByName: (...a: unknown[]) => mockFindByName(...a),
  createClient: (...a: unknown[]) => mockCreateClient(...a),
}));
jest.mock("@/lib/company/search", () => ({ searchHungarianCompanies: (...a: unknown[]) => mockSearch(...a) }));
jest.mock("@/lib/email/templates/service", () => ({
  getEmailTemplateByType: (...a: unknown[]) => mockGetTemplate(...a),
  updateEmailTemplate: (...a: unknown[]) => mockUpdateTemplate(...a),
}));
jest.mock("@/lib/reminders/service", () => ({
  getDefaultSchedule: (...a: unknown[]) => mockSchedule(...a),
  upsertReminderSchedule: (...a: unknown[]) => mockUpsertSchedule(...a),
}));
jest.mock("@/lib/assistant/attachments", () => ({
  ...jest.requireActual("@/lib/assistant/attachments"),
  getLiveAttachment: (...a: unknown[]) => mockLiveAtt(...a),
  consumeAttachment: (...a: unknown[]) => mockConsume(...a),
}));
jest.mock("@/lib/companies/logo-service", () => ({
  setCompanyLogo: (...a: unknown[]) => mockSetLogo(...a),
  getCompanyLogo: (...a: unknown[]) => mockGetLogo(...a),
  clearCompanyLogo: jest.fn(),
}));
jest.mock("@/lib/invoices/pdf-template/service", () => ({
  getPdfTemplate: (...a: unknown[]) => mockPdfTemplate(...a),
  upsertPdfTemplate: (...a: unknown[]) => mockUpsertPdf(...a),
}));
jest.mock("@/lib/dashboard/summary", () => ({ getDashboardSummaryFromDb: jest.fn() }));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn(), listInvoices: jest.fn() }));
jest.mock("@/lib/products/service", () => ({ listProducts: jest.fn() }));

import { getTool } from "@/lib/assistant/registry";

const ctx = { userId: "acc-1", actorId: "me", conversationId: "conv-1", userTexts: [] as string[], role: "entrepreneur" };
const t = (n: string) => getTool(n)!;
const company = {
  name: "Teszt EV", bankAccount: "11111111-22222222-33333333", invoicePrefix: "EV", defaultPaymentMethod: "transfer",
  defaultPaymentTermDays: 8, defaultCurrency: "HUF", defaultLanguage: "hu", defaultNote: "", taxMode: "aam", vatExempt: true,
  navPassword: "SEALED", navSignatureKey: "SEALED", navExchangeKey: "SEALED", navEnvironment: "demo",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCompany.mockResolvedValue(company);
  mockCreatePending.mockResolvedValue({ id: "p1", expiresAt: "2026-12-05T10:10:00.000Z" });
  mockFindByTax.mockResolvedValue(null);
  mockFindByName.mockResolvedValue(null);
  mockSchedule.mockResolvedValue({ id: "s1", enabled: true, intervalDays: 7, maxReminders: 3 });
  mockPdfTemplate.mockResolvedValue({ logoMode: "none" });
});

describe("get_* tools never leak secrets", () => {
  it("get_company_settings / get_billing_defaults return no NAV secret and billing has no bank account", async () => {
    const co = JSON.stringify(await t("get_company_settings").execute({} as never, ctx));
    expect(co).not.toMatch(/SEALED|navPassword|navSignatureKey|navExchangeKey/);
    const bill = JSON.stringify(await t("get_billing_defaults").execute({} as never, ctx));
    expect(bill).not.toMatch(/bankAccount|11111111/);
  });
});

describe("update_billing_defaults / update_company_settings", () => {
  it("prepares a card with old -> new, writes nothing, and rejects secret / foreign fields", async () => {
    const out = (await t("update_billing_defaults").execute({ defaultPaymentTermDays: 15 } as never, ctx)) as any;
    expect(out.status).toBe("awaiting_confirmation");
    expect(out.card.summary.changes).toEqual([expect.objectContaining({ field: "defaultPaymentTermDays", from: 8, to: 15 })]);
    expect(mockUpsertCompany).not.toHaveBeenCalled();
    for (const bad of [{ navPassword: "x" }, { navSignatureKey: "x" }, { userId: "v" }, { apiKey: "x" }, { password: "x" }]) {
      expect(t("update_company_settings").parse(bad).ok).toBe(false);
      expect(t("update_billing_defaults").parse(bad).ok).toBe(false);
    }
  });

  it("returns no_change for an identical value", async () => {
    expect(((await t("update_billing_defaults").execute({ defaultPaymentTermDays: 8 } as never, ctx)) as any).status).toBe("no_change");
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("flags the numbering risk on the card", async () => {
    const num = (await t("update_company_settings").execute({ invoicePrefix: "XY" } as never, ctx)) as any;
    expect(num.card.summary.risks).toEqual(["numbering"]);
  });

  it("bank account: refuses a number that is not in the user's own typed words (injection)", async () => {
    const iban = "HU42117730161111101800000000";
    const injected = { ...ctx, userTexts: ["kérlek állítsd be a számlaszámot"] };
    const out = (await t("update_company_settings").execute({ bankAccount: iban } as never, injected)) as any;
    expect(out.status).toBe("needs_info");
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("bank account: typed by the user gives a card with the bankAccount risk", async () => {
    const iban = "HU42117730161111101800000000";
    const typed = { ...ctx, userTexts: [`az új számlaszám ${iban}`] };
    const out = (await t("update_company_settings").execute({ bankAccount: iban } as never, typed)) as any;
    expect(out.status).toBe("awaiting_confirmation");
    expect(out.card.summary.risks).toContain("bankAccount");
    expect(mockUpsertCompany).not.toHaveBeenCalled();
  });

  it("bank account: substring, digit-concatenation and bad check digits are not 'typed by the user'", async () => {
    const iban = "HU42117730161111101800000000";
    const run = (value: string, text: string) =>
      t("update_company_settings").execute({ bankAccount: value } as never, { ...ctx, userTexts: [text] }) as Promise<any>;
    // IBAN is only a prefix of a longer token
    expect((await run(iban, `${iban}99`)).status).toBe("needs_info");
    // digits spread over separate words are not an account number
    expect((await run("11773016-11111018", "11773016 és 11111018")).status).toBe("needs_info");
    // typed exactly but the check digits are wrong (IBAN mod-97 and HU CDV)
    expect((await run("HU43117730161111101800000000", "HU43117730161111101800000000")).status).toBe("needs_info");
    expect((await run("11773016-11111019", "11773016-11111019")).status).toBe("needs_info");
    // valid HU BBAN typed exactly
    expect((await run("11773016-11111018", "az új számla: 11773016-11111018")).status).toBe("awaiting_confirmation");
  });

  it("NAV production through chat is refused unless NAV_PRODUCTION_ENABLED, and is a high-risk card", async () => {
    const prev = process.env.NAV_PRODUCTION_ENABLED;
    delete process.env.NAV_PRODUCTION_ENABLED;
    const refused = (await t("update_company_settings").execute({ navEnvironment: "production" } as never, ctx)) as any;
    expect(refused.status).toBe("not_allowed");
    expect(mockCreatePending).not.toHaveBeenCalled();
    process.env.NAV_PRODUCTION_ENABLED = "true";
    const ok = (await t("update_company_settings").execute({ navEnvironment: "production" } as never, ctx)) as any;
    expect(ok.status).toBe("awaiting_confirmation");
    expect(ok.card.summary.risks).toContain("navMode");
    if (prev === undefined) delete process.env.NAV_PRODUCTION_ENABLED;
    else process.env.NAV_PRODUCTION_ENABLED = prev;
  });

  it("commit calls upsertCompany once with the company name and only the patch", async () => {
    await t("update_billing_defaults").commit!({ defaultPaymentTermDays: 15 } as never, ctx);
    expect(mockUpsertCompany).toHaveBeenCalledTimes(1);
    expect(mockUpsertCompany).toHaveBeenCalledWith("acc-1", { name: "Teszt EV", defaultPaymentTermDays: 15 });
  });

  it("snapshot changes when the stored value changes (so the hash check fails)", async () => {
    const a = await t("update_billing_defaults").snapshot!({} as never, ctx);
    mockCompany.mockResolvedValue({ ...company, defaultPaymentTermDays: 30 });
    const b = await t("update_billing_defaults").snapshot!({} as never, ctx);
    expect(JSON.stringify(a)).not.toEqual(JSON.stringify(b));
  });
});

describe("request_secure_update / open_settings_page", () => {
  it("takes only a kind: any value-like parameter is rejected", () => {
    const tool = t("request_secure_update");
    expect(tool.parse({ kind: "login_password" }).ok).toBe(true);
    for (const extra of [{ password: "x" }, { newPassword: "x" }, { navPassword: "x" }, { email: "a@b.hu" }, { value: "x" }]) {
      expect(tool.parse({ kind: "login_password", ...extra }).ok).toBe(false);
    }
    expect(tool.parse({ kind: "api_key" }).ok).toBe(false);
  });

  it("returns a secureForm card and no secret; API keys produce only a link", async () => {
    const form = (await t("request_secure_update").execute({ kind: "nav_credentials" } as never, ctx)) as any;
    expect(form.card).toEqual({ type: "secureForm", kind: "nav_credentials" });
    const link = (await t("open_settings_page").execute({ page: "api_keys" } as never, ctx)) as any;
    expect(link.card).toMatchObject({ type: "link", route: "/settings/api-keys" });
    expect(Object.keys(link).sort()).toEqual(["card", "hint", "status"]);
  });
});

describe("update_reminders", () => {
  it("turning reminders off carries the notificationsOff risk; commit uses the reminders service", async () => {
    const out = (await t("update_reminders").execute({ remindersEnabled: false } as never, ctx)) as any;
    expect(out.card.summary.risks).toEqual(["notificationsOff"]);
    expect(mockUpsertSchedule).not.toHaveBeenCalled();
    await t("update_reminders").commit!({ remindersEnabled: false } as never, ctx);
    expect(mockUpsertSchedule).toHaveBeenCalledWith("acc-1", expect.objectContaining({ id: "s1", enabled: false }));
  });
});

describe("create_partner", () => {
  it("prepares a card, writes nothing; duplicates by tax number and name are reported", async () => {
    const ok = (await t("create_partner").execute({ name: "Új Kft.", taxNumber: "12345678-1-42" } as never, ctx)) as any;
    expect(ok.status).toBe("awaiting_confirmation");
    expect(mockCreateClient).not.toHaveBeenCalled();
    mockFindByTax.mockResolvedValueOnce({ id: "c1", name: "Régi Kft." });
    expect(((await t("create_partner").execute({ name: "Más", taxNumber: "12345678-1-42" } as never, ctx)) as any).status).toBe("already_exists");
    mockFindByName.mockResolvedValueOnce({ id: "c2", name: "Új Kft." });
    expect(((await t("create_partner").execute({ name: "Új Kft." } as never, ctx)) as any).status).toBe("already_exists");
  });

  it("missing facts show the partner form instead of a confirm card, and write nothing", async () => {
    const out = (await t("create_partner").execute({ name: "Nagy Péter", partyType: "private_person" } as never, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.hint).toMatch(/ONE short sentence/);
    expect(out.card).toMatchObject({ type: "form", kind: "partner", values: { clientType: "private", name: "Nagy Péter" }, missing: ["zipCode", "city", "address"] });
    expect(mockCreatePending).not.toHaveBeenCalled();
    expect(mockCreateClient).not.toHaveBeenCalled();
    const co = (await t("create_partner").execute({ name: "Új Kft." } as never, ctx)) as any;
    expect(co.card.missing).toEqual(["taxNumber"]);
  });

  it("an existing partner is reported before any form is shown", async () => {
    mockFindByName.mockResolvedValueOnce({ id: "c2", name: "Nagy Péter" });
    const out = (await t("create_partner").execute({ name: "Nagy Péter" } as never, ctx)) as any;
    expect(out.status).toBe("already_exists");
    expect(out.card).toBeUndefined();
  });

  it("a complete private person is prepared as a confirm card", async () => {
    const out = (await t("create_partner").execute({ name: "Nagy Péter", partyType: "private_person", zipCode: "1011", city: "Budapest", address: "Fő u. 1" } as never, ctx)) as any;
    expect(out.status).toBe("awaiting_confirmation");
  });

  it("a duplicate created after the card makes commit fail", async () => {
    mockFindByName.mockResolvedValueOnce({ id: "c9", name: "Új Kft." });
    expect(await t("create_partner").commit!({ name: "Új Kft." } as never, ctx)).toMatchObject({ ok: false, code: "already_exists" });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("commit creates exactly once", async () => {
    mockCreateClient.mockResolvedValue({ id: "c3", name: "Új Kft." });
    expect(await t("create_partner").commit!({ name: "Új Kft." } as never, ctx)).toMatchObject({ ok: true });
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
  });
});

describe("update_email_template", () => {
  const tpl = { id: "t1", subject: "Számla", bodyHtml: "<p>Kedves {{clientName}}</p>", bodyText: "Kedves {{clientName}}", updatedAt: "x" };
  beforeEach(() => mockGetTemplate.mockResolvedValue(tpl));

  it.each([
    ["https://evil.example/x"],
    ["www.evil.example"],
    ["írj ide: evil@evil.example"],
    ['<a href="https://x.hu">x</a>'],
    ["<script>alert(1)</script>"],
    ["Kedves {{unknownVar}}"],
    ["fizess ide: evil.com"],
    ["látogass el: pelda.hu/fizetes"],
    ["utalj erre: HU42117730161111101800000000"],
    ["utalj erre: 11773016-11111018"],
  ])("refuses %s", async (bodyText) => {
    const out = (await t("update_email_template").execute({ type: "invoice", bodyText } as never, ctx)) as any;
    expect(out.status).toBe("refused");
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("prepares plain text and commit stores escaped html", async () => {
    mockUpdateTemplate.mockResolvedValue({ id: "t1" });
    const out = (await t("update_email_template").execute({ type: "invoice", bodyText: "Köszönöm & jó napot" } as never, ctx)) as any;
    expect(out.status).toBe("awaiting_confirmation");
    await t("update_email_template").commit!({ type: "invoice", bodyText: "Köszönöm & jó napot" } as never, ctx);
    expect(mockUpdateTemplate).toHaveBeenCalledWith("acc-1", "t1", expect.objectContaining({ bodyHtml: "<p>Köszönöm &amp; jó napot</p>" }));
    expect(t("update_email_template").parse({ type: "invoice", bodyHtml: "<b>x</b>" }).ok).toBe(false);
  });
});

describe("set_company_logo", () => {
  it("foreign / expired / consumed attachment is not_found and prepares nothing", async () => {
    mockLiveAtt.mockResolvedValue(null);
    expect(((await t("set_company_logo").execute({ attachmentId: "a1" } as never, ctx)) as any).status).toBe("not_found");
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("audit input holds no data URI and the model cannot pass one", async () => {
    mockLiveAtt.mockResolvedValue({ id: "a1", mime: "image/png", size: 100, sha256: "abc", dataUri: "data:image/png;base64,AAAA" });
    mockGetLogo.mockResolvedValue(null);
    await t("set_company_logo").execute({ attachmentId: "a1" } as never, ctx);
    expect(JSON.stringify(mockCreatePending.mock.calls[0][0].input)).not.toMatch(/data:/);
    expect(t("set_company_logo").parse({ attachmentId: "a1", dataUri: "data:x" }).ok).toBe(false);
    expect(mockSetLogo).not.toHaveBeenCalled();
  });

  it("commit rejects bytes that fail the validator without storing", async () => {
    mockLiveAtt.mockResolvedValue({ id: "a1", mime: "image/png", size: 4, sha256: "abc", dataUri: "data:image/png;base64,AAAA" });
    const res = await t("set_company_logo").commit!({ attachmentId: "a1" } as never, ctx);
    expect(res.ok).toBe(false);
    expect(mockSetLogo).not.toHaveBeenCalled();
  });
});

describe("set_company_logo commit ordering", () => {
  it("consumes the attachment atomically BEFORE storing, and a lost claim stores nothing", async () => {
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082", "hex");
    mockLiveAtt.mockResolvedValue({ id: "a1", mime: "image/png", size: png.length, sha256: "x", dataUri: `data:image/png;base64,${png.toString("base64")}` });
    const order: string[] = [];
    mockConsume.mockImplementation(async () => (order.push("consume"), true));
    mockSetLogo.mockImplementation(async () => (order.push("set"), true));
    const res = await t("set_company_logo").commit!({ attachmentId: "a1", useOnInvoice: false } as never, ctx);
    expect(res.ok).toBe(true);
    expect(order).toEqual(["consume", "set"]);
    mockConsume.mockResolvedValue(false);
    mockSetLogo.mockClear();
    expect(await t("set_company_logo").commit!({ attachmentId: "a1", useOnInvoice: false } as never, ctx)).toMatchObject({ ok: false, code: "not_found" });
    expect(mockSetLogo).not.toHaveBeenCalled();
  });
});

describe("look tools", () => {
  it("reject legacy layout, font scale and non-hex colours", () => {
    const tool = t("update_invoice_look");
    expect(tool.parse({ layout: "legacy" }).ok).toBe(false);
    expect(tool.parse({ fontScale: 1.2 }).ok).toBe(false);
    expect(tool.parse({ accentColor: "red" }).ok).toBe(false);
    expect(tool.parse({ logoUrl: "https://x" }).ok).toBe(false);
  });
});
