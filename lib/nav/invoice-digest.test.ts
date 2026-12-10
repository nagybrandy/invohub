/** @jest-environment node */
// queryInvoiceDigest (INBOUND): request XML, response parsing, date windows,
// and the mapping to incoming_invoice rows. Never a live NAV endpoint.
import { buildRequestSignature } from "@/lib/nav/crypto";
import { createNavRealClient } from "@/lib/nav/real-client";
import { buildQueryInvoiceDigestRequestXml, getNavSoftwareInfo } from "@/lib/nav/request-xml";
import { digestToIncomingRow, digestWindows, parseInvoiceDigestResponse, MAX_DIGEST_WINDOW_DAYS } from "@/lib/nav/invoice-digest";
import { extractTag } from "@/lib/nav/xml-utils";

const CREDS = { login: "l", password: "p", signKey: "s", exchangeKey: "e", taxNumber: "11111111", environment: "test", source: "own" } as const;

const RESPONSE = `<?xml version="1.0" encoding="UTF-8"?>
<QueryInvoiceDigestResponse xmlns="http://schemas.nav.gov.hu/OSA/3.0/api" xmlns:common="http://schemas.nav.gov.hu/NTCA/1.0/common">
  <common:header><common:requestId>RID1</common:requestId></common:header>
  <common:result><common:funcCode>OK</common:funcCode></common:result>
  <invoiceDigestResult>
    <currentPage>1</currentPage>
    <availablePage>2</availablePage>
    <invoiceDigest>
      <invoiceNumber>SZ-2026/0042</invoiceNumber>
      <invoiceOperation>CREATE</invoiceOperation>
      <invoiceCategory>NORMAL</invoiceCategory>
      <invoiceIssueDate>2026-11-20</invoiceIssueDate>
      <supplierTaxNumber>22222222</supplierTaxNumber>
      <supplierName>Irodaszer &amp; Társa Kft.</supplierName>
      <customerTaxNumber>11111111</customerTaxNumber>
      <paymentMethod>TRANSFER</paymentMethod>
      <paymentDate>2026-12-05</paymentDate>
      <currency>HUF</currency>
      <invoiceNetAmount>10000</invoiceNetAmount>
      <invoiceNetAmountHUF>10000</invoiceNetAmountHUF>
      <invoiceVatAmount>2700</invoiceVatAmount>
      <invoiceVatAmountHUF>2700</invoiceVatAmountHUF>
    </invoiceDigest>
    <invoiceDigest>
      <invoiceNumber>EU-77</invoiceNumber>
      <invoiceOperation>MODIFY</invoiceOperation>
      <invoiceCategory>SIMPLIFIED</invoiceCategory>
      <invoiceIssueDate>2026-11-25</invoiceIssueDate>
      <supplierTaxNumber>33333333</supplierTaxNumber>
      <supplierName>Felhő Zrt.</supplierName>
      <currency>EUR</currency>
      <invoiceNetAmount>100.5</invoiceNetAmount>
      <invoiceVatAmount>27.14</invoiceVatAmount>
      <originalInvoiceNumber>EU-70</originalInvoiceNumber>
      <modificationIndex>1</modificationIndex>
    </invoiceDigest>
  </invoiceDigestResult>
</QueryInvoiceDigestResponse>`;

describe("buildQueryInvoiceDigestRequestXml", () => {
  it("asks for INBOUND invoices by issue date, page first, signed like the other requests", () => {
    const ts = new Date(Date.UTC(2026, 11, 10, 10, 0, 0));
    const xml = buildQueryInvoiceDigestRequestXml(CREDS, "RIDX", ts, getNavSoftwareInfo(), {
      page: 2,
      dateFrom: "2026-11-05",
      dateTo: "2026-12-09",
    });
    expect(xml).toContain("<QueryInvoiceDigestRequest");
    expect(xml).toContain('xmlns="http://schemas.nav.gov.hu/OSA/3.0/api"');
    expect(extractTag(xml, "page")).toBe("2");
    expect(extractTag(xml, "invoiceDirection")).toBe("INBOUND");
    expect(extractTag(xml, "dateFrom")).toBe("2026-11-05");
    expect(extractTag(xml, "dateTo")).toBe("2026-12-09");
    expect(extractTag(xml, "requestSignature")).toBe(buildRequestSignature({ requestId: "RIDX", timestamp: ts, signKey: "s" }));
    // QueryInvoiceDigestRequestType order: page, invoiceDirection, invoiceQueryParams
    expect(xml.indexOf("<page>")).toBeLessThan(xml.indexOf("<invoiceDirection>"));
    expect(xml.indexOf("<invoiceDirection>")).toBeLessThan(xml.indexOf("<invoiceQueryParams>"));
    expect(xml).toMatch(/<mandatoryQueryParams>\s*<invoiceIssueDate>\s*<dateFrom>/);
  });
});

describe("parseInvoiceDigestResponse", () => {
  it("reads the paging and every digest", () => {
    const parsed = parseInvoiceDigestResponse(RESPONSE);
    expect(parsed.currentPage).toBe(1);
    expect(parsed.availablePage).toBe(2);
    expect(parsed.digests).toHaveLength(2);
    expect(parsed.digests[0]).toMatchObject({
      invoiceNumber: "SZ-2026/0042",
      invoiceOperation: "CREATE",
      invoiceIssueDate: "2026-11-20",
      supplierTaxNumber: "22222222",
      supplierName: "Irodaszer & Társa Kft.",
      paymentDate: "2026-12-05",
      currency: "HUF",
      invoiceNetAmount: 10000,
      invoiceVatAmount: 2700,
    });
    expect(parsed.digests[1]).toMatchObject({ invoiceOperation: "MODIFY", originalInvoiceNumber: "EU-70", modificationIndex: 1, currency: "EUR" });
  });

  it("is empty (page 0 of 0) when NAV has nothing", () => {
    const empty = `<QueryInvoiceDigestResponse><invoiceDigestResult><currentPage>1</currentPage><availablePage>0</availablePage></invoiceDigestResult></QueryInvoiceDigestResponse>`;
    expect(parseInvoiceDigestResponse(empty)).toEqual({ currentPage: 1, availablePage: 0, digests: [] });
  });
});

describe("digestWindows", () => {
  it("splits a range into issue-date windows of at most MAX_DIGEST_WINDOW_DAYS days, newest first", () => {
    const windows = digestWindows("2026-09-01", "2026-12-10");
    expect(windows[0].dateTo).toBe("2026-12-10");
    expect(windows[windows.length - 1].dateFrom).toBe("2026-09-01");
    for (const w of windows) {
      const days = (Date.parse(w.dateTo) - Date.parse(w.dateFrom)) / 86_400_000 + 1;
      expect(days).toBeLessThanOrEqual(MAX_DIGEST_WINDOW_DAYS);
    }
    // contiguous, no gaps or overlaps
    for (let i = 1; i < windows.length; i++) {
      expect(Date.parse(windows[i - 1].dateFrom) - Date.parse(windows[i].dateTo)).toBe(86_400_000);
    }
  });

  it("is a single window for a short range and empty for an inverted one", () => {
    expect(digestWindows("2026-12-01", "2026-12-10")).toEqual([{ dateFrom: "2026-12-01", dateTo: "2026-12-10" }]);
    expect(digestWindows("2026-12-10", "2026-12-01")).toEqual([]);
  });
});

describe("digestToIncomingRow", () => {
  it("keys the row by supplier tax number + invoice number and totals net + VAT", () => {
    const [first, second] = parseInvoiceDigestResponse(RESPONSE).digests;
    expect(digestToIncomingRow(first)).toEqual({
      navInvoiceId: "22222222/SZ-2026/0042",
      supplierName: "Irodaszer & Társa Kft.",
      supplierTaxNumber: "22222222",
      invoiceNumber: "SZ-2026/0042",
      issueDate: "2026-11-20",
      dueDate: "2026-12-05",
      totalAmount: "12700.00",
      currency: "HUF",
    });
    expect(digestToIncomingRow(second)).toMatchObject({ navInvoiceId: "33333333/EU-77", dueDate: null, totalAmount: "127.64", currency: "EUR" });
  });
});

describe("real client queryInvoiceDigest", () => {
  const saved = process.env.NAV_SOFTWARE_ID;
  beforeEach(() => {
    process.env.NAV_SOFTWARE_ID = "ABCDEFGHIJ1234567X";
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.NAV_SOFTWARE_ID;
    else process.env.NAV_SOFTWARE_ID = saved;
  });

  it("POSTs to the test endpoint and returns the parsed page", async () => {
    const fetchMock = jest.fn().mockResolvedValue({ status: 200, text: async () => RESPONSE });
    global.fetch = fetchMock as unknown as typeof fetch;
    const page = await createNavRealClient("test").queryInvoiceDigest(CREDS, { page: 1, dateFrom: "2026-11-05", dateTo: "2026-12-09" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api-test.onlineszamla.nav.gov.hu/invoiceService/v3/queryInvoiceDigest");
    expect(page.availablePage).toBe(2);
    expect(page.digests).toHaveLength(2);
  });

  it("throws on a NAV error envelope", async () => {
    const error = `<GeneralErrorResponse><result><funcCode>ERROR</funcCode><errorCode>INVALID_REQUEST</errorCode><message>Hibás időszak</message></result></GeneralErrorResponse>`;
    global.fetch = jest.fn().mockResolvedValue({ status: 400, text: async () => error }) as unknown as typeof fetch;
    await expect(createNavRealClient("test").queryInvoiceDigest(CREDS, { page: 1, dateFrom: "2026-11-05", dateTo: "2026-12-09" })).rejects.toThrow(
      /INVALID_REQUEST|400/,
    );
  });
});
