// lib/help/search.ts
// Client-side, synchronous, accent-insensitive search over the live help
// videos (docs/plans/2026-12-05-video-help-centre.md §4). No network, no
// dependency. The index is built from listHelpVideos(), so coming_soon
// entries are never searchable.
import { listHelpVideos } from "@/lib/help/index";
import { pickText } from "@/lib/help/text";
import type { HelpLocale, HelpVideo, Localized } from "@/lib/help/types";
import { fold } from "@/lib/search/fold";
import type { HighlightSegment } from "@/lib/search/global-search";

export const MIN_HELP_QUERY_LENGTH = 2;
const MAX_HITS_PER_VIDEO = 3;
const SNIPPET_WINDOW = 158; // + up to two "…" = 160
const TITLE_ALL_BONUS = 3;
/** The video whose title starts with the query ("szamla" -> "Számla kiállítása") wins over later mentions. */
const TITLE_PREFIX_BONUS = 5;
const FALLBACK_FACTOR = 0.8;

export type HelpHitKind = "chapter" | "step" | "transcript";
export type HelpHit = {
  kind: HelpHitKind;
  /** null → link to the start of the video. */
  atSeconds: number | null;
  snippet: string;
  segments: HighlightSegment[];
};
export type HelpSearchResult = {
  video: HelpVideo;
  score: number;
  titleSegments: HighlightSegment[];
  /** Shown as «proforma» when only a synonym matched. */
  matchedKeyword: string | null;
  hits: HelpHit[];
  moreHits: number;
};

type FieldKind = "title" | "keyword" | "goal" | "chapter" | "step" | "transcript";
const WEIGHT: Record<FieldKind, number> = { title: 10, keyword: 8, goal: 5, chapter: 6, step: 4, transcript: 2 };
const KIND_ORDER: Record<HelpHitKind, number> = { chapter: 0, step: 1, transcript: 2 };

type Variant = { lang: HelpLocale; text: string; spaced: string; joined: string };
type Field = { kind: FieldKind; at: number | null; variants: Variant[] };
type VideoIndex = { video: HelpVideo; fields: Field[] };

// ---------------------------------------------------------------------------
// Folding / tokenising
// ---------------------------------------------------------------------------

const SEPARATORS = /[\s\-_.,;:!?()[\]{}«»"'’`/\\*·–—…+&|<>=#%@^~]/g;

function spacedFold(text: string): string {
  return fold(text).folded.replace(SEPARATORS, " ");
}

function joinedFold(text: string): string {
  return fold(text).folded.replace(/[-_'’`]/g, "").replace(SEPARATORS, " ");
}

function tokenise(query: string): string[] {
  const all = spacedFold(query.trim()).split(" ").filter(Boolean);
  const long = all.filter((t) => t.length >= 2);
  return long.length > 0 ? long : all;
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

function variantsOf(text: Localized): Variant[] {
  const out: Variant[] = [{ lang: "hu", text: text.hu, spaced: spacedFold(text.hu), joined: joinedFold(text.hu) }];
  if (text.en && text.en !== text.hu) {
    out.push({ lang: "en", text: text.en, spaced: spacedFold(text.en), joined: joinedFold(text.en) });
  }
  return out;
}

let indexCache: VideoIndex[] | null = null;

function getIndex(): VideoIndex[] {
  if (indexCache) return indexCache;
  indexCache = listHelpVideos().map((video) => {
    const fields: Field[] = [
      { kind: "title", at: null, variants: variantsOf(video.title) },
      { kind: "goal", at: null, variants: variantsOf(video.goal) },
      ...video.keywords.map((k): Field => ({ kind: "keyword", at: null, variants: variantsOf({ hu: k }) })),
      ...video.chapters.map((c): Field => ({ kind: "chapter", at: c.startSeconds, variants: variantsOf(c.title) })),
      ...video.steps.map((s): Field => ({ kind: "step", at: s.atSeconds ?? null, variants: variantsOf(s.text) })),
      ...video.transcript.map((c): Field => ({ kind: "transcript", at: c.startSeconds, variants: variantsOf(c.text) })),
    ];
    return { video, fields };
  });
  return indexCache;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/** 0 = no match; 2 = whole word; 1.5 = word start; 1 = inside a word. */
function multiplier(variant: Variant, term: string): number {
  let best = 0;
  let from = 0;
  const s = variant.spaced;
  while (from <= s.length - term.length) {
    const at = s.indexOf(term, from);
    if (at === -1) break;
    const wordStart = at === 0 || s[at - 1] === " ";
    const wordEnd = at + term.length === s.length || s[at + term.length] === " ";
    best = Math.max(best, wordStart && wordEnd ? 2 : wordStart ? 1.5 : 1);
    from = at + 1;
  }
  if (best === 0 && variant.joined.includes(term)) best = 1;
  return best;
}

type ResolvedTerm = { term: string; factor: number };

function existsAnywhere(term: string): boolean {
  return getIndex().some(({ fields }) =>
    fields.some((f) => f.variants.some((v) => v.spaced.includes(term) || v.joined.includes(term))),
  );
}

/** Suffix fallback for Hungarian inflection: drop 1 then 2 trailing characters (never below 4). */
function resolveTerm(term: string): ResolvedTerm | null {
  if (existsAnywhere(term)) return { term, factor: 1 };
  if (term.length >= 5) {
    for (const drop of [1, 2]) {
      const stem = term.slice(0, term.length - drop);
      if (stem.length >= 4 && existsAnywhere(stem)) return { term: stem, factor: FALLBACK_FACTOR };
    }
  }
  return null;
}

function termScore(variants: Variant[], rt: ResolvedTerm, weight: number): number {
  let best = 0;
  for (const v of variants) best = Math.max(best, multiplier(v, rt.term));
  return best * weight * rt.factor;
}

// ---------------------------------------------------------------------------
// Highlighting
// ---------------------------------------------------------------------------

type Range = [number, number];

function matchRanges(text: string, terms: string[]): Range[] {
  const { folded, origin } = fold(text);
  const ranges: Range[] = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    while (from <= folded.length - term.length) {
      const at = folded.indexOf(term, from);
      if (at === -1) break;
      ranges.push([origin[at], origin[at + term.length - 1] + 1]);
      from = at + term.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

function segmentsFor(text: string, terms: string[]): HighlightSegment[] {
  if (!text) return [];
  const ranges = matchRanges(text, terms);
  if (ranges.length === 0) return [{ text, match: false }];
  const out: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) out.push({ text: text.slice(cursor, start), match: false });
    out.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), match: false });
  return out;
}

/** Highlights `query` in `text` (accent- and inflection-tolerant) — used by the transcript and steps. */
export function highlightQuery(text: string, query: string): HighlightSegment[] {
  const terms = tokenise(query)
    .map((t) => resolveTerm(t)?.term ?? t)
    .filter(Boolean);
  if (terms.length === 0) return text ? [{ text, match: false }] : [];
  return segmentsFor(text, terms);
}

function snippetFor(text: string, terms: string[]): string {
  if (text.length <= SNIPPET_WINDOW + 2) return text;
  const ranges = matchRanges(text, terms);
  const firstStart = ranges.length > 0 ? ranges[0][0] : 0;
  let begin = Math.max(0, firstStart - 50);
  if (begin > 0) {
    const space = text.indexOf(" ", begin);
    begin = space === -1 || space >= firstStart ? begin : space + 1;
  }
  let end = Math.min(text.length, begin + SNIPPET_WINDOW);
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > Math.max(begin, firstStart)) end = space;
  }
  return `${begin > 0 ? "…" : ""}${text.slice(begin, end).trim()}${end < text.length ? "…" : ""}`;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

type Evaluated = {
  entry: VideoIndex;
  score: number;
  matched: boolean[];
  /** Title-only score (incl. the prefix bonus): videos whose title matches rank first. */
  titleScore: number;
};

function evaluate(entry: VideoIndex, resolved: (ResolvedTerm | null)[]): Evaluated {
  const matched = resolved.map(() => false);
  let score = 0;
  let titleAll = resolved.length > 0;
  let titleScore = 0;
  resolved.forEach((rt, i) => {
    if (!rt) {
      titleAll = false;
      return;
    }
    const bestByKind = new Map<FieldKind, number>();
    for (const field of entry.fields) {
      const s = termScore(field.variants, rt, WEIGHT[field.kind]);
      if (s > 0 && s > (bestByKind.get(field.kind) ?? 0)) bestByKind.set(field.kind, s);
    }
    for (const s of bestByKind.values()) score += s;
    titleScore += bestByKind.get("title") ?? 0;
    matched[i] = bestByKind.size > 0;
    if (!bestByKind.has("title")) titleAll = false;
  });
  if (titleAll) score += TITLE_ALL_BONUS;
  const first = resolved[0];
  if (first) {
    const titleField = entry.fields.find((f) => f.kind === "title");
    if (titleField?.variants.some((v) => v.spaced.startsWith(first.term))) {
      score += TITLE_PREFIX_BONUS;
      titleScore += TITLE_PREFIX_BONUS;
    }
  }
  return { entry, score, matched, titleScore };
}

function buildResult(ev: Evaluated, resolved: (ResolvedTerm | null)[], locale: HelpLocale): HelpSearchResult {
  const active = resolved.filter((r): r is ResolvedTerm => r !== null);
  const terms = active.map((r) => r.term);
  const { video, fields } = ev.entry;

  type Candidate = { kind: HelpHitKind; at: number | null; score: number; text: string };
  const candidates: Candidate[] = [];
  for (const field of fields) {
    if (field.kind !== "chapter" && field.kind !== "step" && field.kind !== "transcript") continue;
    let fieldScore = 0;
    for (const rt of active) fieldScore += termScore(field.variants, rt, WEIGHT[field.kind]);
    if (fieldScore <= 0) continue;
    // Prefer the UI language when it matched, otherwise whichever language did.
    const withScore = field.variants.map((v) => ({
      v,
      s: active.reduce((sum, rt) => sum + multiplier(v, rt.term), 0),
    }));
    const inLocale = withScore.find((x) => x.v.lang === locale && x.s > 0);
    const chosen = inLocale ?? withScore.sort((a, b) => b.s - a.s)[0];
    candidates.push({ kind: field.kind, at: field.at, score: fieldScore, text: chosen.v.text });
  }
  candidates.sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.score - a.score || (a.at ?? 0) - (b.at ?? 0),
  );

  const hits: HelpHit[] = candidates.slice(0, MAX_HITS_PER_VIDEO).map((c) => {
    const snippet = snippetFor(c.text, terms);
    return { kind: c.kind, atSeconds: c.at, snippet, segments: segmentsFor(snippet, terms) };
  });

  let matchedKeyword: string | null = null;
  const uiTitle = pickText(video.title, locale);
  if (matchRanges(uiTitle, terms).length === 0) {
    let bestScore = 0;
    for (const field of fields) {
      if (field.kind !== "keyword") continue;
      const s = active.reduce((sum, rt) => sum + termScore(field.variants, rt, 1), 0);
      if (s > bestScore) {
        bestScore = s;
        matchedKeyword = field.variants[0].text;
      }
    }
  }

  return {
    video,
    score: ev.score,
    titleSegments: segmentsFor(uiTitle, terms),
    matchedKeyword,
    hits,
    moreHits: Math.max(0, candidates.length - hits.length),
  };
}

export function searchHelp(query: string, locale: HelpLocale): { results: HelpSearchResult[]; exact: boolean } {
  if (query.trim().length < MIN_HELP_QUERY_LENGTH) return { results: [], exact: true };
  const tokens = tokenise(query);
  if (tokens.length === 0) return { results: [], exact: true };

  const resolved = tokens.map(resolveTerm);
  if (resolved.every((r) => r === null)) return { results: [], exact: true };

  const evaluated = getIndex().map((entry) => evaluate(entry, resolved));
  let pool = evaluated.filter((ev) => ev.matched.every(Boolean));
  let exact = true;
  if (pool.length === 0 && tokens.length > 1) {
    pool = evaluated.filter((ev) => ev.matched.some(Boolean));
    exact = false;
  }

  // Videos whose title matches come first (by title score, then importance);
  // the rest follow by total score, ties by importance.
  pool.sort((a, b) => {
    const aTitle = a.titleScore > 0;
    const bTitle = b.titleScore > 0;
    if (aTitle !== bTitle) return aTitle ? -1 : 1;
    if (aTitle && a.titleScore !== b.titleScore) return b.titleScore - a.titleScore;
    if (!aTitle && a.score !== b.score) return b.score - a.score;
    return a.entry.video.order - b.entry.video.order;
  });
  return { results: pool.map((ev) => buildResult(ev, resolved, locale)), exact };
}
