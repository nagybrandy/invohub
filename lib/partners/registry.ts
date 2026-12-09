// lib/partners/registry.ts
// Optional name-search provider for the "Cégadatbázis" group. NAV has NO name
// search, and Hungarian registry data is only available through a keyed
// provider, so this is a seam: OpenCorporates switches on when
// OPENCORPORATES_API_TOKEN is set; without it the group is served by the
// company_directory alone. Registry hits carry a name and address but NOT the
// adószám (the cégjegyzékszám is a different number), so the user completes it.
import type { RegistryRow } from "@/lib/partners/search";

const MAX_RESULTS = 8;

type OpenCorporatesCompany = {
  name?: string;
  company_number?: string;
  inactive?: boolean;
  registered_address_in_full?: string | null;
  registered_address?: {
    street_address?: string | null;
    locality?: string | null;
    postal_code?: string | null;
  } | null;
};

/** Pure: OpenCorporates search payload → registry rows (active companies only). */
export function parseOpenCorporatesResults(payload: unknown): RegistryRow[] {
  const companies = (payload as { results?: { companies?: { company?: OpenCorporatesCompany }[] } } | null)?.results
    ?.companies;
  if (!Array.isArray(companies)) return [];
  const out: RegistryRow[] = [];
  for (const entry of companies) {
    const c = entry?.company;
    if (!c?.name || c.inactive === true) continue;
    const addr = c.registered_address;
    out.push({
      key: `registry:${c.company_number ?? c.name}`,
      name: c.name,
      taxNumber: "",
      country: "HU",
      zipCode: addr?.postal_code ?? undefined,
      city: addr?.locality ?? undefined,
      address: addr?.street_address ?? c.registered_address_in_full ?? undefined,
    });
  }
  return out.slice(0, MAX_RESULTS);
}

type Fetcher = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export async function searchRegistryByName(
  query: string,
  deps: { env?: Record<string, string | undefined>; fetcher?: Fetcher } = {}
): Promise<RegistryRow[]> {
  const token = (deps.env ?? process.env).OPENCORPORATES_API_TOKEN;
  if (!token) return [];
  try {
    const fetcher: Fetcher = deps.fetcher ?? ((url) => fetch(url));
    const url =
      "https://api.opencorporates.com/v0.4/companies/search" +
      `?q=${encodeURIComponent(query)}&jurisdiction_code=hu&inactive=false&per_page=${MAX_RESULTS}` +
      `&api_token=${encodeURIComponent(token)}`;
    const res = await fetcher(url);
    if (!res.ok) return [];
    return parseOpenCorporatesResults(await res.json());
  } catch {
    // A flaky third party must never break invoicing — behave as "no hits".
    return [];
  }
}
