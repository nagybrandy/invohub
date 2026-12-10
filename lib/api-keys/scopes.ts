// lib/api-keys/scopes.ts
// Closed list of API-key scopes. A key with `scopes = null` is a legacy
// full-access key; a key with an array is restricted to routes that declare
// a scope it holds (default-deny: a route that declares nothing is closed to
// restricted keys).
export const API_KEY_SCOPES = ["webshop:orders", "webshop:taxpayer"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export function isApiKeyScope(value: unknown): value is ApiKeyScope {
  return typeof value === "string" && (API_KEY_SCOPES as readonly string[]).includes(value);
}

/** Validates scopes at key creation. Returns null when the input is invalid. */
export function parseScopes(input: unknown): ApiKeyScope[] | null {
  if (!Array.isArray(input)) return null;
  if (!input.every(isApiKeyScope)) return null;
  return Array.from(new Set(input));
}

export function keyAllows(scopes: readonly string[] | null, required: ApiKeyScope | undefined): boolean {
  if (scopes === null) return true;
  if (!required) return false;
  return scopes.filter(isApiKeyScope).includes(required);
}

/**
 * A webshop connection may bind only a restricted key whose scopes are all
 * webshop scopes and include webshop:orders. Legacy (NULL) keys never qualify.
 */
export function isWebshopKeyScopes(scopes: readonly string[] | null): boolean {
  if (!scopes || scopes.length === 0) return false;
  return scopes.every((s) => s.startsWith("webshop:") && isApiKeyScope(s)) && scopes.includes("webshop:orders");
}
