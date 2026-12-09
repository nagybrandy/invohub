// lib/webshop/taxpayer-lookup.ts
// Checkout adószám lookup for a webshop (POST /api/v1/webshop/taxpayer-lookup).
// Privacy (owner decision "Companies only"): name and address are returned ONLY
// when NAV says the taxpayer is an ORGANIZATION. Egyéni vállalkozók and anything
// else get just { status: "valid" } and the shopper types the details.
import type { CompanyLookupResult } from "@/lib/company/lookup";
import { parseHuTaxNumber } from "@/lib/webshop/hu-tax-number";

export type ShopLookupResult = {
  status: "valid" | "invalid" | "notFound" | "unavailable" | "notConfigured";
  name?: string;
  zip?: string;
  city?: string;
  address?: string;
};

export const SHOP_LOOKUP_TIMEOUT_MS = 5_000;

export type ShopLookupDeps = {
  lookup: (normalizedTaxNumber: string) => Promise<CompanyLookupResult | null>;
  timeoutMs?: number;
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

export async function lookupTaxpayerForShop(taxNumber: string, deps: ShopLookupDeps): Promise<ShopLookupResult> {
  const parsed = parseHuTaxNumber(taxNumber);
  if (!parsed.ok) return { status: "invalid" };
  let found: CompanyLookupResult | null;
  try {
    found = await withTimeout(deps.lookup(parsed.normalized), deps.timeoutMs ?? SHOP_LOOKUP_TIMEOUT_MS);
  } catch {
    return { status: "unavailable" };
  }
  if (!found) return { status: "notFound" };
  // An empty name is the demo-mode placeholder: no real NAV answer is available.
  if (!found.name?.trim()) return { status: "notConfigured" };
  if (found.incorporation !== "ORGANIZATION") return { status: "valid" };
  return { status: "valid", name: found.name, zip: found.zipCode, city: found.city, address: found.address };
}
