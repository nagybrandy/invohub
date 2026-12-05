import { pickText, resolveHelpLocale } from "@/lib/help/text";

describe("resolveHelpLocale", () => {
  it("keeps Hungarian and sends every other UI language to English (then Hungarian via pickText)", () => {
    expect(resolveHelpLocale("hu")).toBe("hu");
    expect(resolveHelpLocale("hu-HU")).toBe("hu");
    expect(resolveHelpLocale("en")).toBe("en");
    expect(resolveHelpLocale("ar")).toBe("en");
    expect(resolveHelpLocale(undefined)).toBe("hu");
  });

  it("falls back to Hungarian text where English is missing", () => {
    expect(pickText({ hu: "szia" }, resolveHelpLocale("ru"))).toBe("szia");
  });
});
