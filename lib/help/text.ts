// lib/help/text.ts
import type { HelpLocale, Localized } from "@/lib/help/types";

/** English falls back to Hungarian where no translation exists yet. */
export function pickText(text: Localized, locale: HelpLocale): string {
  return (locale === "en" ? text.en : undefined) ?? text.hu;
}
