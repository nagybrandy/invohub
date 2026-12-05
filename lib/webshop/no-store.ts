// lib/webshop/no-store.ts
// JSON responses of the webshop plugin endpoints must never be cached by a
// proxy or CDN (they carry per-order and per-taxpayer data).
export function jsonNoStore(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
