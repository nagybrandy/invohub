// lib/nav-receipt/issuing-software.test.ts
// Spec v1.3 §2.1.3 point 2: the issuingSoftware/name sent in a report must be
// registered first via /issuing-software/create. ensureIssuingSoftware lists
// what NAV already has and registers the name only when it is missing.
import {
  buildCreateIssuingSoftwareXml,
  buildIssuingSoftwareListXml,
  clearIssuingSoftwareCache,
  ensureIssuingSoftware,
} from "@/lib/nav-receipt/issuing-software";

const mockFetch = jest.fn();
global.fetch = mockFetch as any;

function respond(ok: boolean, body: string, status = ok ? 200 : 400) {
  mockFetch.mockResolvedValueOnce({ ok, status, text: () => Promise.resolve(body) });
}

const listWith = (...names: string[]) =>
  `<ns2:IssuingSoftwareListResponse xmlns="http://schemas.nav.gov.hu/NTCA/2.0/common/service" xmlns:ns2="http://schemas.nav.gov.hu/NTCA/1.0/receipt"><resultCode>SUCCESS</resultCode><ns2:issuingSoftwareList>${names
    .map((n) => `<ns2:software><ns2:name>${n}</ns2:name></ns2:software>`)
    .join("")}</ns2:issuingSoftwareList></ns2:IssuingSoftwareListResponse>`;

describe("request XML", () => {
  it("builds IssuingSoftwareListRequest with srv:context and the 8-digit taxPayerId", () => {
    const xml = buildIssuingSoftwareListXml("12345678-1-42");
    expect(xml).toContain("<IssuingSoftwareListRequest");
    expect(xml).toContain('xmlns:srv="http://schemas.nav.gov.hu/NTCA/2.0/common/service"');
    expect(xml).toMatch(/<srv:context>\s*<srv:requestId>[^<]+<\/srv:requestId>/);
    expect(xml).toContain("<taxPayerId>12345678</taxPayerId>");
  });

  it("builds CreateIssuingSoftwareRequest with taxPayerId then name, escaped", () => {
    const xml = buildCreateIssuingSoftwareXml("12345678", "InvoHub & co");
    expect(xml).toContain("<CreateIssuingSoftwareRequest");
    expect(xml.indexOf("<taxPayerId>12345678</taxPayerId>")).toBeLessThan(xml.indexOf("<name>"));
    expect(xml).toContain("<name>InvoHub &amp; co</name>");
  });
});

describe("ensureIssuingSoftware", () => {
  beforeEach(() => {
    clearIssuingSoftwareCache();
    mockFetch.mockReset();
  });

  it("does not register a name NAV already lists", async () => {
    respond(true, listWith("Other", "InvoHub"));
    const result = await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test");
    expect(result).toEqual({ ok: true, created: false });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://bv-receipt-if.enyugta.nav.gov.hu/v1/issuing-software/list");
    expect(init.headers.Authorization).toBe("Bearer tok");
  });

  it("registers a missing name via /issuing-software/create", async () => {
    respond(true, listWith("Other"));
    respond(true, "<ns2:CreateIssuingSoftwareResponse><resultCode>SUCCESS</resultCode></ns2:CreateIssuingSoftwareResponse>");
    const result = await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test");
    expect(result).toEqual({ ok: true, created: true });
    const [url, init] = mockFetch.mock.calls[1];
    expect(url).toBe("https://bv-receipt-if.enyugta.nav.gov.hu/v1/issuing-software/create");
    expect(init.body).toContain("<name>InvoHub</name>");
  });

  it("registers when NAV lists no software at all", async () => {
    respond(true, listWith());
    respond(true, "<CreateIssuingSoftwareResponse><resultCode>SUCCESS</resultCode></CreateIssuingSoftwareResponse>");
    expect(await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test")).toEqual({ ok: true, created: true });
  });

  it("asks NAV once per process for the same taxpayer and name", async () => {
    respond(true, listWith("InvoHub"));
    await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test");
    await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("returns NAV's error when registration fails, and does not cache it", async () => {
    respond(true, listWith());
    respond(false, "<GeneralErrorResponse><resultCode>ERROR</resultCode><message>Invalid name</message></GeneralErrorResponse>");
    const result = await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Invalid name");
    respond(true, listWith("InvoHub"));
    expect(await ensureIssuingSoftware("InvoHub", "12345678", "tok", "test")).toEqual({ ok: true, created: false });
  });

  it("refuses a name NAV's pattern would reject, without calling NAV", async () => {
    const result = await ensureIssuingSoftware("InvoHub™ (beta)", "12345678", "tok", "test");
    expect(result.ok).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
