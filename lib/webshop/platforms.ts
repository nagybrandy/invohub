// lib/webshop/platforms.ts
// Closed list of webshop platforms the settings screen shows. Only
// "available" ones may be connected; "comingSoon" ones render a chip and no
// button (no date, no marketing claim).
export type PlatformAvailability = "available" | "comingSoon";

export const WEBSHOP_PLATFORMS = [
  { id: "woocommerce", availability: "available" },
  { id: "shopify", availability: "comingSoon" },
  { id: "unas", availability: "comingSoon" },
  { id: "shoprenter", availability: "comingSoon" },
] as const satisfies readonly { id: string; availability: PlatformAvailability }[];

export type WebshopPlatformId = (typeof WEBSHOP_PLATFORMS)[number]["id"];

export function isAvailablePlatform(id: unknown): id is WebshopPlatformId {
  return WEBSHOP_PLATFORMS.some((p) => p.id === id && p.availability === "available");
}

export const MAX_SHOP_URL_LENGTH = 2048;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Normalized origin (https only; http allowed for localhost), or null when unusable. */
export function normalizeShopUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SHOP_URL_LENGTH || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol === "https:") return url.hostname.includes(".") || LOCAL_HOSTS.has(url.hostname) ? url.origin : null;
  if (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname)) return url.origin;
  return null;
}
