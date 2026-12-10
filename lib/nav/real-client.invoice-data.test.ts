/** @jest-environment node */
// queryInvoiceData against a mocked fetch — never a live NAV endpoint.
import { buildQueryInvoiceDataRequestXml, getNavSoftwareInfo } from "@/lib/nav/request-xml";
import { createNavRealClient } from "@/lib/nav/real-client";
import { buildRequestSignature } from "@/lib/nav/crypto";
import { extractTag } from "@/lib/nav/xml-utils";

const CREDS = {
  login: "l",
  password: "p",
  signKey: "s",
  exchangeKey: "e",
  taxNumber: "11111111",
  environment: "test",
  source: "own",
} as const;

const INVOICE_XML = "<InvoiceData><invoiceNumber>INV-1</invoiceNumber></InvoiceData>";
const OK_RESPONSE = `<QueryInvoiceDataResponse><result><funcCode>OK</funcCode></result>
<invoiceDataResult><invoiceData>${Buffer.from(INVOICE_XML).toString("base64")}</invoiceData>
<compressedContentIndicator>false</compressedContentIndicator></invoiceDataResult></QueryInvoiceDataResponse>`;

describe("buildQueryInvoiceDataRequestXml", () => {
  it("asks for the OUTBOUND invoice by number, signed like the other requests", () => {
    const ts = new Date(Date.UTC(2026, 0, 1, 10, 0, 0));
    const xml = buildQueryInvoiceDataRequestXml(CREDS, "RIDX", ts, getNavSoftwareInfo(), "INV-1");
    expect(xml).toContain("<QueryInvoiceDataRequest");
    expect(xml).toContain('xmlns="http://schemas.nav.gov.hu/OSA/3.0/api"');
    expect(extractTag(xml, "invoiceNumber")).toBe("INV-1");
    expect(extractTag(xml, "invoiceDirection")).toBe("OUTBOUND");
    expect(extractTag(xml, "requestSignature")).toBe(
      buildRequestSignature({ requestId: "RIDX", timestamp: ts, signKey: "s" })
    );
    // element order of InvoiceNumberQueryType: invoiceNumber then invoiceDirection
    expect(xml.indexOf("<invoiceNumber>")).toBeLessThan(xml.indexOf("<invoiceDirection>"));
    expect(xml).toContain("<invoiceNumberQuery>");
  });

  it("escapes the invoice number", () => {
    const xml = buildQueryInvoiceDataRequestXml(CREDS, "RIDX", new Date(), getNavSoftwareInfo(), "A&B");
    expect(xml).toContain("<invoiceNumber>A&amp;B</invoiceNumber>");
  });
});

describe("real client queryInvoiceData", () => {
  const saved = process.env.NAV_SOFTWARE_ID;
  beforeEach(() => {
    process.env.NAV_SOFTWARE_ID = "ABCDEFGHIJ1234567X";
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.NAV_SOFTWARE_ID;
    else process.env.NAV_SOFTWARE_ID = saved;
  });

  function mockFetch(status: number, body: string) {
    const fn = jest.fn().mockResolvedValue({ status, text: async () => body });
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  it("POSTs to /queryInvoiceData on the test endpoint and decodes the base64 invoice data", async () => {
    const fetchMock = mockFetch(200, OK_RESPONSE);
    const result = await createNavRealClient("test").queryInvoiceData(CREDS, "INV-1");
    expect(result).toEqual({ found: true, invoiceDataXml: INVOICE_XML });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/queryInvoiceData$/);
    expect(String(fetchMock.mock.calls[0][0])).not.toMatch(/^https:\/\/api\.onlineszamla/);
  });

  it("reports found:false when NAV has no such invoice", async () => {
    mockFetch(
      200,
      "<GeneralErrorResponse><result><funcCode>ERROR</funcCode><errorCode>INVOICE_NUMBER_NOT_FOUND</errorCode><message>nope</message></result></GeneralErrorResponse>"
    );
    expect(await createNavRealClient("test").queryInvoiceData(CREDS, "INV-1")).toEqual({ found: false });
  });

  it("throws on other NAV errors and HTTP failures", async () => {
    mockFetch(
      200,
      "<R><result><funcCode>ERROR</funcCode><errorCode>INVALID_REQUEST</errorCode><message>bad</message></result></R>"
    );
    await expect(createNavRealClient("test").queryInvoiceData(CREDS, "INV-1")).rejects.toThrow(/INVALID_REQUEST/);
    mockFetch(500, "boom");
    await expect(createNavRealClient("test").queryInvoiceData(CREDS, "INV-1")).rejects.toThrow(/HTTP 500/);
  });

  it("throws when the response carries no invoiceData", async () => {
    mockFetch(200, "<R><result><funcCode>OK</funcCode></result></R>");
    await expect(createNavRealClient("test").queryInvoiceData(CREDS, "INV-1")).rejects.toThrow(/invoiceData/);
  });
});
