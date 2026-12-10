// lib/partners/http.ts
// Every partner-search response is `Cache-Control: no-store` (spec 2026-12-05
// §4.2): a profile that was switched off must disappear on the next request,
// and nothing here may sit in a shared cache.
export function noStoreJson(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
