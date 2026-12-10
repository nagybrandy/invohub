// lib/nav-receipt/report.test.ts
import { invalidateReceiptDataReport, modifyReceiptDataReport, submitReceiptDataReport } from "@/lib/nav-receipt/report";
import { clearAuthCache } from "@/lib/nav-receipt/auth";
import type { DailyReceiptReport, NavReceiptCredentials } from "@/lib/nav-receipt/types";

const testCredentials: NavReceiptCredentials = {
  technicalUser: "testuser",
  technicalPassword: "testpass",
  signingKey: "signkey123",
  taxNumber: "12345678",
};

const testReport: DailyReceiptReport = {
  taxPayerId: "12345678",
  issuingSoftwareName: "InvoHub",
  applicableDate: "2026-07-12",
  serialNumber: "NYG-2026-001",
  currency: "HUF",
  exchangeRate: null,
  vatCategoryItems: [{ vat: "27%", saleDocument: 127000, modifyingDocument: 0 }],
  total: 127000,
  numberOfSaleDocument: 40,
  numberOfModifyingDocument: 0,
};

jest.mock("@/lib/nav-receipt/issuing-software", () => ({
  ensureIssuingSoftware: jest.fn().mockResolvedValue({ ok: true, created: false }),
}));
const { ensureIssuingSoftware } = require("@/lib/nav-receipt/issuing-software");

const mockFetch = jest.fn();
global.fetch = mockFetch as any;

function mockAuthSuccess() {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: () =>
      Promise.resolve(
        `<AuthTokenResponse><token>test-token</token><validTo>${new Date(
          Date.now() + 3_600_000
        ).toISOString()}</validTo></AuthTokenResponse>`
      ),
  });
}

describe("submitReceiptDataReport", () => {
  beforeEach(() => {
    clearAuthCache();
    mockFetch.mockReset();
  });

  it("posts to <base>/receipt/create with Authorization: Bearer <token> and returns the parsed id", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () =>
        Promise.resolve(
          "<CreateReceiptResponse><resultCode>OK</resultCode><id>12345678_20260712_3</id></CreateReceiptResponse>"
        ),
    });

    const result = await submitReceiptDataReport(testReport, testCredentials, "test");

    expect(result).toEqual({ ok: true, reportId: "12345678_20260712_3" });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const [url, init] = mockFetch.mock.calls[1];
    expect(url).toBe("https://bv-receipt-if.enyugta.nav.gov.hu/v1/receipt/create");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("returns { ok: false, error } containing NAV's message on a NAV error, with no retry", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () =>
        Promise.resolve(
          "<GeneralExceptionResponse><resultCode>VALIDATION_ERROR</resultCode><message>Bad data</message></GeneralExceptionResponse>"
        ),
    });

    const result = await submitReceiptDataReport(testReport, testCredentials, "test");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("Bad data");
    // auth + one create call — no retry of the failed create call.
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("registers the issuing software name before the report, with the same token", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve("<CreateReceiptResponse><id>12345678_20260712_3</id></CreateReceiptResponse>"),
    });
    await submitReceiptDataReport(testReport, testCredentials, "test");
    expect(ensureIssuingSoftware).toHaveBeenCalledWith("InvoHub", "12345678", "test-token", "test");
  });

  it("does not send the report when the software name cannot be registered", async () => {
    mockAuthSuccess();
    (ensureIssuingSoftware as jest.Mock).mockResolvedValueOnce({ ok: false, error: "ERROR Invalid name" });
    const result = await submitReceiptDataReport(testReport, testCredentials, "test");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Invalid name");
    expect(mockFetch).toHaveBeenCalledTimes(1); // auth only
  });
});

describe("modifyReceiptDataReport / invalidateReceiptDataReport", () => {
  beforeEach(() => {
    clearAuthCache();
    mockFetch.mockReset();
  });

  it("modify posts to /receipt/modify naming the old id and returns the NEW report id", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve("<ModifyReceiptResponse><resultCode>OK</resultCode><id>12345678_20260712_4</id></ModifyReceiptResponse>"),
    });
    const result = await modifyReceiptDataReport("12345678_20260712_3", testReport, testCredentials, "test");
    expect(result).toEqual({ ok: true, reportId: "12345678_20260712_4" });
    const [url, init] = mockFetch.mock.calls[1];
    expect(url).toBe("https://bv-receipt-if.enyugta.nav.gov.hu/v1/receipt/modify");
    expect(init.body).toContain("<id>12345678_20260712_3</id>");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("modify returns NAV's error, no retry", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve("<GeneralErrorResponse><resultCode>ERROR</resultCode><message>Already invalidated</message></GeneralErrorResponse>"),
    });
    const result = await modifyReceiptDataReport("12345678_20260712_3", testReport, testCredentials, "test");
    expect(result).toEqual({ ok: false, error: "ERROR Already invalidated" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("invalidate posts to /receipt/invalidate; an OK answer without an id is success", async () => {
    mockAuthSuccess();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve("<InvalidateReceiptResponse><resultCode>OK</resultCode></InvalidateReceiptResponse>"),
    });
    const result = await invalidateReceiptDataReport("12345678_20260712_3", testCredentials, "test");
    expect(result).toEqual({ ok: true });
    expect(mockFetch.mock.calls[1][0]).toBe("https://bv-receipt-if.enyugta.nav.gov.hu/v1/receipt/invalidate");
  });
});
