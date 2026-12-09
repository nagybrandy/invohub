// lib/i18n/locales/ui-locales-parity.test.ts
// de / fr / ar / fa / es / ru are machine-made locales (pending native
// review) covering the app UI and the public landing page. They must mirror en.ts's key structure, with i18next plural
// suffix families respected: en has `_one`/`_other`, Arabic needs
// zero/one/two/few/many/other, Russian one/few/many/other.
import en from "@/lib/i18n/locales/en";
import ar from "@/lib/i18n/locales/ar";
import fa from "@/lib/i18n/locales/fa";
import es from "@/lib/i18n/locales/es";
import ru from "@/lib/i18n/locales/ru";
import de from "@/lib/i18n/locales/de";
import fr from "@/lib/i18n/locales/fr";
import { flattenTranslationKeys } from "@/lib/i18n/flatten-keys";
import { UI_LOCALE_EN_FALLBACK_SECTIONS } from "@/lib/i18n/locales/fallback-sections";

const PLURAL_RE = /^(.*)_(zero|one|two|few|many|other)$/;
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))].sort();
const skip = (key: string) => UI_LOCALE_EN_FALLBACK_SECTIONS.includes(key.split(".")[0]);

type Family = { variants: Map<string, string> };
function families(flat: Map<string, string>) {
  const bases = new Map<string, Family>();
  for (const [key, value] of flat) {
    if (skip(key)) continue;
    const m = PLURAL_RE.exec(key);
    const base = m ? m[1] : key;
    const fam = bases.get(base) ?? { variants: new Map() };
    fam.variants.set(m ? m[2] : "", value);
    bases.set(base, fam);
  }
  return bases;
}

const enFamilies = families(flattenTranslationKeys(en));
const PLURAL_CATEGORIES = {
  ar: ["zero", "one", "two", "few", "many", "other"],
  fa: ["one", "other"],
  es: ["one", "many", "other"],
  ru: ["one", "few", "many", "other"],
  de: ["one", "other"],
  fr: ["one", "many", "other"],
} as const;
const locales = { de, fr, ar, fa, es, ru } as const;

describe.each(Object.entries(locales))("%s locale", (code, tree) => {
  const flat = flattenTranslationKeys(tree);
  const own = families(flat);

  it("has the same key bases as en (plural suffix families aside)", () => {
    expect([...enFamilies.keys()].filter((k) => !own.has(k))).toEqual([]);
    expect([...own.keys()].filter((k) => !enFamilies.has(k))).toEqual([]);
  });

  it("has exactly the plural categories the language needs", () => {
    // Pinned (not read from Intl.PluralRules) so the test does not depend on
    // the ICU version of the runtime; es lists "many" for large numbers.
    const needed = PLURAL_CATEGORIES[code as keyof typeof PLURAL_CATEGORIES].slice().sort();
    const bad: string[] = [];
    for (const [base, fam] of enFamilies) {
      if (!fam.variants.has("one") && !fam.variants.has("other")) continue;
      const have = [...(own.get(base)?.variants.keys() ?? [])].sort();
      if (have.join() !== needed.join()) bad.push(`${base}: ${have} != ${needed}`);
    }
    expect(bad).toEqual([]);
  });

  it("keeps the same {{placeholders}} per key", () => {
    const drift: string[] = [];
    for (const [base, enFam] of enFamilies) {
      const enSet = placeholders([...enFam.variants.values()].join(" "));
      for (const [suffix, value] of own.get(base)?.variants ?? []) {
        const got = placeholders(value);
        const isPlural = suffix !== "";
        // A plural variant (e.g. "one" -> "a day") may drop {{count}}.
        const want = isPlural ? enSet.filter((p) => got.includes(p) || p !== "count") : enSet;
        if (got.join() !== want.join()) drift.push(`${base}${suffix ? "_" + suffix : ""}: ${got} vs ${enSet}`);
      }
    }
    expect(drift).toEqual([]);
  });

  it("has no empty strings", () => {
    expect([...flat].filter(([, v]) => v.trim() === "").map(([k]) => k)).toEqual([]);
  });
});
