// lib/invoices/e-invoice/download.test.ts
import i18n from "i18next";
import { downloadEInvoice, eInvoiceDownloadMessage } from "@/lib/invoices/e-invoice/download";
import hu from "@/lib/i18n/locales/hu";
import en from "@/lib/i18n/locales/en";

function response(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

describe("downloadEInvoice", () => {
  it("fetches with the session cookie and saves under the server's filename", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response(200, "<Invoice/>", { "Content-Disposition": 'attachment; filename="INV-1.ubl.xml"' })
    );
    const save = jest.fn().mockReturnValue(true);
    const result = await downloadEInvoice("inv 1", { fetchImpl, save, baseUrl: "https://app.test" });
    expect(fetchImpl).toHaveBeenCalledWith("https://app.test/api/invoices/inv%201/e-invoice", { credentials: "include" });
    expect(save).toHaveBeenCalledWith("INV-1.ubl.xml", expect.anything());
    expect(result).toEqual({ ok: true });
  });

  it("reports webOnly where nothing can be saved", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, "<Invoice/>"));
    expect(await downloadEInvoice("i", { fetchImpl, save: () => false, baseUrl: "" })).toEqual({ ok: false, code: "webOnly" });
  });

  it("passes the 422 problems through", async () => {
    const problems = [{ field: "seller.taxNumber", code: "missing" }];
    const fetchImpl = jest.fn().mockResolvedValue(response(422, JSON.stringify({ code: "eInvoiceIncomplete", problems })));
    expect(await downloadEInvoice("i", { fetchImpl, save: jest.fn(), baseUrl: "" })).toEqual({ ok: false, code: "incomplete", problems });
  });

  it.each([
    ["a 500", () => Promise.resolve(response(500, "{}"))],
    ["a network error", () => Promise.reject(new Error("offline"))],
  ])("reports failed on %s", async (_label, impl) => {
    const save = jest.fn();
    expect(await downloadEInvoice("i", { fetchImpl: jest.fn(impl) as never, save, baseUrl: "" })).toEqual({ ok: false, code: "failed" });
    expect(save).not.toHaveBeenCalled();
  });
});

describe("eInvoiceDownloadMessage", () => {
  beforeAll(async () => {
    await i18n.init({ lng: "hu", resources: { hu: { translation: hu }, en: { translation: en } } });
  });

  it("is null on success", () => {
    expect(eInvoiceDownloadMessage(i18n.t, { ok: true })).toBeNull();
  });

  it("lists every distinct problem in one Hungarian sentence", () => {
    const message = eInvoiceDownloadMessage(i18n.t, {
      ok: false,
      code: "incomplete",
      problems: [
        { field: "seller.taxNumber", code: "missing" },
        { field: "buyer.address", code: "missing" },
        { field: "seller.taxNumber", code: "invalid" },
      ],
    });
    expect(message).toBe(
      "Az e-számla nem készíthető el: hiányzik vagy hibás a céged adószáma a beállításokban; hiányos a vevő neve vagy címe a számlán"
    );
  });

  it("has an English text for every key", async () => {
    await i18n.changeLanguage("en");
    for (const field of ["status", "seller.name", "seller.address", "exchangeRate", "referencedInvoiceNumber", "lineItems", "weird"]) {
      const message = eInvoiceDownloadMessage(i18n.t, { ok: false, code: "incomplete", problems: [{ field, code: "missing" }] });
      expect(message).not.toContain("invoices.eInvoice");
    }
    expect(eInvoiceDownloadMessage(i18n.t, { ok: false, code: "webOnly" })).toMatch(/web/);
    await i18n.changeLanguage("hu");
  });
});
