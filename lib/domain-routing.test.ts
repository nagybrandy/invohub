// lib/domain-routing.test.ts
import { getDomainRedirect } from "@/lib/domain-routing";

const config = {
  marketingHost: "invohub.hu",
  appHost: "app.invohub.hu",
};

describe("domain routing", () => {
  it("moves authenticated product routes from marketing to app host", () => {
    expect(
      getDomainRedirect("invohub.hu", "/invoices/new?from=home", config),
    ).toBe("https://app.invohub.hu/invoices/new?from=home");
  });

  it("serves the public invoice pay page on the app host", () => {
    expect(getDomainRedirect("invohub.hu", "/pay?token=abc", config)).toBe("https://app.invohub.hu/pay?token=abc");
    expect(getDomainRedirect("app.invohub.hu", "/pay?token=abc", config)).toBeNull();
  });

  it("keeps marketing and assets on the marketing host", () => {
    expect(getDomainRedirect("invohub.hu", "/", config)).toBeNull();
    expect(getDomainRedirect("invohub.hu", "/_expo/app.js", config)).toBeNull();
  });

  it("sends the app root to login and marketing pages to marketing host", () => {
    expect(getDomainRedirect("app.invohub.hu", "/", config)).toBe(
      "https://app.invohub.hu/login",
    );
    expect(
      getDomainRedirect("app.invohub.hu", "/adatkezeles", config),
    ).toBe("https://invohub.hu/adatkezeles");
    expect(getDomainRedirect("app.invohub.hu", "/blog", config)).toBe(
      "https://invohub.hu/blog",
    );
    expect(
      getDomainRedirect("app.invohub.hu", "/blog/magyar-szamlazas-alapok", config),
    ).toBe("https://invohub.hu/blog/magyar-szamlazas-alapok");
  });

  it("serves the public pricing page from the marketing host", () => {
    for (const path of ["/arak", "/pricing"]) {
      expect(getDomainRedirect("app.invohub.hu", path, config)).toBe(`https://invohub.hu${path}`);
      expect(getDomainRedirect("invohub.hu", path, config)).toBeNull();
    }
  });

  it("serves the public developer docs from the marketing host, API calls stay put", () => {
    expect(getDomainRedirect("app.invohub.hu", "/developers", config)).toBe(
      "https://invohub.hu/developers",
    );
    expect(getDomainRedirect("invohub.hu", "/developers", config)).toBeNull();
    expect(getDomainRedirect("app.invohub.hu", "/api/v1/invoices", config)).toBeNull();
    expect(getDomainRedirect("invohub.hu", "/api/v1/invoices", config)).toBeNull();
  });

  it("ignores preview and local hosts", () => {
    expect(getDomainRedirect("localhost:8081", "/dashboard", config)).toBeNull();
  });
});
