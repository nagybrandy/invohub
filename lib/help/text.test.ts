import en from "@/lib/i18n/locales/en";
import hu from "@/lib/i18n/locales/hu";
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

describe("help count strings are plural-aware", () => {
  it.each(["resultsCount", "resultsAnnounce", "matchCount", "moreHits", "chaptersCount"])("%s has _one and _other in hu and en", (key) => {
    for (const dict of [en, hu]) {
      const help = dict.help as Record<string, string>;
      expect(typeof help[`${key}_one`]).toBe("string");
      expect(typeof help[`${key}_other`]).toBe("string");
      expect(help[key]).toBeUndefined();
    }
  });
});
