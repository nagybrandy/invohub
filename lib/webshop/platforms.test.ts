import { WEBSHOP_PLATFORMS, isAvailablePlatform, normalizeShopUrl } from "@/lib/webshop/platforms";

describe("WEBSHOP_PLATFORMS", () => {
  it("offers WooCommerce only; the rest are coming soon", () => {
    const byId = Object.fromEntries(WEBSHOP_PLATFORMS.map((p) => [p.id, p.availability]));
    expect(byId).toEqual({
      woocommerce: "available",
      shopify: "comingSoon",
      unas: "comingSoon",
      shoprenter: "comingSoon",
    });
  });

  it("isAvailablePlatform is a closed allow-list", () => {
    expect(isAvailablePlatform("woocommerce")).toBe(true);
    expect(isAvailablePlatform("shopify")).toBe(false);
    expect(isAvailablePlatform("magento")).toBe(false);
    expect(isAvailablePlatform(undefined)).toBe(false);
  });
});

describe("normalizeShopUrl", () => {
  it("reduces an https URL to its origin", () => {
    expect(normalizeShopUrl("https://Minta-Bolt.hu/shop/?a=1#x")).toBe("https://minta-bolt.hu");
  });
  it("adds https when the scheme is missing", () => {
    expect(normalizeShopUrl("minta-bolt.hu")).toBe("https://minta-bolt.hu");
  });
  it("rejects plain http except for localhost", () => {
    expect(normalizeShopUrl("http://minta-bolt.hu")).toBeNull();
    expect(normalizeShopUrl("http://localhost:8080")).toBe("http://localhost:8080");
  });
  it("rejects URLs longer than 2048 characters", () => {
    expect(normalizeShopUrl(`https://x.hu/${"a".repeat(2048)}`)).toBeNull();
    expect(normalizeShopUrl(`https://x.hu/${"a".repeat(100)}`)).toBe("https://x.hu");
  });
  it("rejects junk and other schemes", () => {
    expect(normalizeShopUrl("")).toBeNull();
    expect(normalizeShopUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeShopUrl("ftp://x.hu")).toBeNull();
    expect(normalizeShopUrl("not a url")).toBeNull();
  });
});
