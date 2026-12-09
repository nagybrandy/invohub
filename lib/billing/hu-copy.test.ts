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

// Owner decision 2026-12-08: the beta stays free for everyone, but paid plans
// are purchasable on the web now (voluntarily). The copy must not say otherwise.
describe("paid plans are described as purchasable during the beta", () => {
  const en = require("@/lib/i18n/locales/en").default;
  it.each([["hu", hu], ["en", en]])("%s pricing copy no longer says paid plans cannot be bought", (_l, dict) => {
    const flat = flattenTranslationKeys(dict);
    const text = ["pricing.ctaNote", "pricing.beta", "pricing.meta.description"].map((k) => String(flat.get(k))).join(" ");
    expect(text).not.toMatch(/nem vásárolhatók|cannot be bought|before paid plans start|minden csomag ingyenes\.|every plan is free during/i);
  });
  it("hu ctaNote says a paid plan can be bought now", () => {
    expect(String(flattenTranslationKeys(hu).get("pricing.ctaNote"))).toMatch(/megvásárolható/);
  });
});
