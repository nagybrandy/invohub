import { isApiKeyScope, isWebshopKeyScopes, keyAllows, parseScopes } from "@/lib/api-keys/scopes";

describe("api key scopes", () => {
  it("knows the closed scope list", () => {
    expect(isApiKeyScope("webshop:orders")).toBe(true);
    expect(isApiKeyScope("webshop:taxpayer")).toBe(true);
    expect(isApiKeyScope("admin")).toBe(false);
  });

  it("parseScopes rejects unknown values and dedupes", () => {
    expect(parseScopes(["webshop:orders", "webshop:orders"])).toEqual(["webshop:orders"]);
    expect(parseScopes(["nope"])).toBeNull();
    expect(parseScopes("webshop:orders")).toBeNull();
    expect(parseScopes([])).toEqual([]);
  });

  // The default-deny matrix from the spec (section 2.2).
  it("legacy key (null scopes) is allowed everywhere", () => {
    expect(keyAllows(null, undefined)).toBe(true);
    expect(keyAllows(null, "webshop:orders")).toBe(true);
  });
  it("restricted key is denied on routes that declare no scope", () => {
    expect(keyAllows(["webshop:orders"], undefined)).toBe(false);
  });
  it("restricted key is allowed only when the route scope is held", () => {
    expect(keyAllows(["webshop:orders"], "webshop:orders")).toBe(true);
    expect(keyAllows(["webshop:taxpayer"], "webshop:orders")).toBe(false);
    expect(keyAllows([], "webshop:orders")).toBe(false);
  });
  it("unknown strings stored on a key are ignored at check time", () => {
    expect(keyAllows(["bogus"], "webshop:orders")).toBe(false);
  });

  describe("isWebshopKeyScopes (which keys a webshop connection may bind)", () => {
    it("accepts only restricted keys limited to webshop scopes", () => {
      expect(isWebshopKeyScopes(["webshop:orders"])).toBe(true);
      expect(isWebshopKeyScopes(["webshop:orders", "webshop:taxpayer"])).toBe(true);
    });
    it("rejects legacy NULL-scope, empty, orders-less and mixed/unknown keys", () => {
      expect(isWebshopKeyScopes(null)).toBe(false);
      expect(isWebshopKeyScopes([])).toBe(false);
      expect(isWebshopKeyScopes(["webshop:taxpayer"])).toBe(false);
      expect(isWebshopKeyScopes(["webshop:orders", "bogus"])).toBe(false);
    });
  });
});
