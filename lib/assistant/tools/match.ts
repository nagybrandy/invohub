// lib/assistant/tools/match.ts
// Accent-insensitive name matching shared by the partner/product tools.
import type { ChoiceOption } from "@/lib/assistant/cards";

export function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Substring matches; a single exact (folded) name match wins over partial ones. */
export function matchByName<T extends { name: string }>(rows: T[], query: string): T[] {
  const q = fold(query);
  const matches = rows.filter((r) => fold(r.name).includes(q));
  const exact = matches.filter((r) => fold(r.name) === q);
  return exact.length === 1 ? exact : matches;
}

export function partnerOption(c: { id: string; name: string; taxNumber?: string; city?: string }): ChoiceOption {
  return { id: c.id, label: c.name, detail: [c.taxNumber, c.city].filter(Boolean).join(" · ") || undefined };
}
