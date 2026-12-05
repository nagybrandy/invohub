// lib/assistant/knowledge/faq.ts
// Loads and validates the committed DigitalConto FAQ knowledge file. A file that is
// missing or fails validation turns FAQ answering off (getFaqKnowledge() -> null);
// everything else in the assistant keeps working.
import raw from "@/lib/assistant/knowledge/digitalconto-faq.json";
import type { FaqEntry } from "@/lib/assistant/knowledge/parse-faq";
import { SECTION_META } from "@/lib/assistant/knowledge/sections";

export type FaqRecord = FaqEntry & { excluded: boolean; excluded_reason?: string };

export type FaqKnowledge = {
  schema_version: number;
  source: string;
  fetched_at: string;
  source_modified_at: string | null;
  content_hash: string;
  entries: FaqRecord[];
};

export function validateFaqKnowledge(value: unknown): FaqKnowledge | null {
  const v = value as Partial<FaqKnowledge> | null;
  if (!v || v.schema_version !== 1 || !Array.isArray(v.entries) || v.entries.length === 0) return null;
  const seen = new Set<string>();
  for (const e of v.entries) {
    if (!e || typeof e.id !== "string" || (e.lang !== "hu" && e.lang !== "en")) return null;
    if (typeof e.question !== "string" || !e.question || typeof e.answer !== "string" || !e.answer) return null;
    if (typeof e.url !== "string" || !e.url.startsWith("https://digitalconto.hu/")) return null;
    if (typeof e.excluded !== "boolean" || !e.section || typeof e.section.id !== "string") return null;
    const key = `${e.id}@${e.lang}`;
    if (seen.has(key)) return null;
    seen.add(key);
  }
  return v as FaqKnowledge;
}

let cached: FaqKnowledge | null | undefined;

export function getFaqKnowledge(): FaqKnowledge | null {
  if (cached === undefined) cached = validateFaqKnowledge(raw);
  return cached;
}

/** Test hook: replace (or clear with undefined) the loaded knowledge. */
export function setFaqKnowledgeForTests(value: FaqKnowledge | null | undefined): void {
  cached = value;
}

/** True when an answer drawn from this section needs the "not tax advice" disclaimer. */
export function sectionIsTax(sectionId: string): boolean {
  return SECTION_META[sectionId]?.tax ?? true;
}

export function findFaqEntry(id: string, lang: "hu" | "en"): FaqRecord | undefined {
  const k = getFaqKnowledge();
  return k?.entries.find((e) => e.id === id && e.lang === lang && !e.excluded) ?? k?.entries.find((e) => e.id === id && !e.excluded);
}
