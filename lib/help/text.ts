// lib/help/text.ts
import type { HelpLocale, Localized } from "@/lib/help/types";

/** Hungarian stays Hungarian; every other UI language (ar/fa/es/ru, en) reads English, then Hungarian. */
export function resolveHelpLocale(language: string | undefined | null): HelpLocale {
  if (!language) return "hu";
  return language.toLowerCase().startsWith("hu") ? "hu" : "en";
}

/** English falls back to Hungarian where no translation exists yet. */
export function pickText(text: Localized, locale: HelpLocale): string {
  return (locale === "en" ? text.en : undefined) ?? text.hu;
}
