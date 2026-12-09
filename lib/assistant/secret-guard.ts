// lib/assistant/secret-guard.ts
// Secrets never pass through the model. The chat composer blocks a message that
// looks like it carries one (and offers the secure form instead); the server
// redacts the same patterns before anything is persisted or sent to OpenAI
// (backstop for clients that skip the check). Pure, shared by client and server.
export const REDACTED = "[redacted]";

// Order matters: specific shapes first, then the generic "password-ish keyword + value".
const VALUE_PATTERNS: RegExp[] = [
  // InvoHub API keys.
  /\bih_(?:pk|sk)_[A-Za-z0-9]{16,}\b/g,
  // OpenAI-style keys.
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  // Bearer tokens.
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  // NAV signing keys are uuid-like: 8-4-4-4-12 hex.
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  // NAV exchange keys (and similar): a bare 32-char hex token.
  /\b[0-9a-f]{32}\b/gi,
  // NAV sign key as the portal prints it: 2-4-24, e.g. ce-8f5e-215119fa7dd621DLMRHRLH2S.
  /\b[a-z0-9]{2}-[a-z0-9]{4}-[A-Za-z0-9]{24}\b/gi,
  // NAV exchange key: 16 upper-case alphanumerics with at least one letter and one digit
  // (a plain invoice number such as INV20260007 has no 16-char all-caps run, and "-" breaks \b runs).
  /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{16}\b/g,
];

// "jelszavam Tavasz2026!", "my password is Hunter22x": a password word, optional filler,
// then a token of 6+ characters that contains a digit or a symbol (so ordinary words never match).
const PROSE_PASSWORD =
  /((?<![\p{L}\p{N}])(?:jelsz\p{L}*|password|passwd|pwd|pw)\s*(?:is|az|legyen|:|=)?\s*)((?=\S*[\d!@#$%^&*?_+])[^\s,;]{6,})/giu;

// Only a real assignment ("kulcs: …", "password = …") counts; "A jelszó beállításához" does not.
const ASSIGNMENT_VALUE = /(?<![\p{L}\p{N}])(jelsz[oó]|password|passwd|pwd|kulcs|secret|token|titkos)\s*[:=]\s*([^\s,;]{4,})/giu;

export function looksLikeSecret(text: string): boolean {
  for (const re of VALUE_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) return true;
  }
  PROSE_PASSWORD.lastIndex = 0;
  if (PROSE_PASSWORD.test(text)) return true;
  ASSIGNMENT_VALUE.lastIndex = 0;
  return ASSIGNMENT_VALUE.test(text);
}

export type SecureKindGuess = "nav_credentials" | "login_password";

/** Which secure form to offer when a message was blocked. */
export function guessSecureKind(text: string): SecureKindGuess {
  const nav = /\bnav\b|technikai|alá[ií]r[oó]|csere\s*kulcs|exchange|sign(ing)?\s*key|[0-9a-f]{8}-[0-9a-f]{4}-|[0-9a-f]{32}/i;
  return nav.test(text) ? "nav_credentials" : "login_password";
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const re of VALUE_PATTERNS) out = out.replace(re, REDACTED);
  out = out.replace(PROSE_PASSWORD, (_m, lead: string) => `${lead}${REDACTED}`);
  out = out.replace(ASSIGNMENT_VALUE, (_m, keyword: string) => `${keyword}: ${REDACTED}`);
  return out;
}

/** Redacts every string inside a JSON-like value (audit input, tool results). */
export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T;
  if (Array.isArray(value)) return value.map(redactDeep) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, redactDeep(v)])) as T;
  }
  return value;
}
