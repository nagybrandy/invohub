import { buildPayPageUrl, createPayToken, isWellFormedPayToken } from "@/lib/payments/online/token";

describe("pay tokens", () => {
  it("are 43-char base64url strings and unique", () => {
    const a = createPayToken();
    expect(isWellFormedPayToken(a)).toBe(true);
    expect(createPayToken()).not.toBe(a);
  });

  it("rejects malformed input", () => {
    expect(isWellFormedPayToken("short")).toBe(false);
    expect(isWellFormedPayToken(`${"a".repeat(42)}/`)).toBe(false);
    expect(isWellFormedPayToken(undefined)).toBe(false);
  });

  it("builds the pay page url", () => {
    expect(buildPayPageUrl("https://app.example.hu/", "abc")).toBe("https://app.example.hu/pay?token=abc");
  });
});
