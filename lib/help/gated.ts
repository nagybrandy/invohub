// lib/help/gated.ts
// Slugs of help videos whose feature is NOT live yet (Barion payment link,
// bank-statement import, AI assistant, webshop plugin). Only the slugs live in
// the app: their prepared scripts stay in docs/plans/2026-12-05-video-help-centre.md
// so no unshipped feature description ships in the client bundle (CLAUDE.md).
// The content selectors never know these slugs, so they resolve to not-found.
export const GATED_HELP_SLUGS = [
  "barion-fizetesi-link",
  "banki-kivonat-importalasa",
  "ai-asszisztens",
  "webshop-bovitmeny-beallitasa",
] as const;
