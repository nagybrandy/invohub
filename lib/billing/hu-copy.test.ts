import hu from "@/lib/i18n/locales/hu";
import { flattenTranslationKeys } from "@/lib/i18n/flatten-keys";

// "A Alap" / "A Üzlet" are wrong Hungarian (az before a vowel). The copy must not
// put a hard-coded article in front of the plan name.
describe("Hungarian subscription copy", () => {
  const entries = [...flattenTranslationKeys(hu).entries()].filter(([k, v]) => k.startsWith("subscription.") && typeof v === "string" && v.includes("{{plan}}"));

  it("has plan-name strings to check", () => {
    expect(entries.length).toBeGreaterThan(3);
  });

  it.each(["Alap", "Üzlet", "Pro", "Ingyenes"])("never renders an article glitch with %s", (name) => {
    for (const [key, value] of entries) {
      const rendered = (value as string).replace(/\{\{plan\}\}/g, name);
      expect({ key, bad: /(^|[\s(])(A|a) (Alap|Üzlet|Ingyenes)\b|(^|[\s(])(Az|az) Pro\b/.test(rendered) }).toEqual({ key, bad: false });
    }
  });
});
