// lib/company/search.ts
// "Search among Hungarian companies" for the partner field of an invoice.
//
// Two real sources, in order of how much we can trust them:
//   1. A typed adószám (8 digits, or 8-1-2 form) → NAV queryTaxpayer via
//      lookupCompanyByTaxNumber: authoritative name + address, free, and the
//      only source that yields the adószám an invoice needs.
//   2. A typed name → an external company registry. NAV has NO name search,
//      so this is a seam: OpenCorporates when OPENCORPORATES_API_TOKEN is set,
//      else the free GLEIF search (lib/company/gleif.ts) when
//      COMPANY_NAME_SEARCH_PROVIDER=gleif; without a provider the name search
//      returns nothing and the UI keeps offering saved partners + adószám
//      lookup. Registry hits carry a name and address but usually NOT the
//      adószám — the cégjegyzékszám is a different number — so the user
//      completes that.
import type { Company } from "@/lib/companies/service";
import type { CompanyLookupResult } from "@/lib/company/lookup";
import { lookupCompanyCached } from "@/lib/company/lookup-server";
import { resolveNameSearchProvider, searchGleif } from "@/lib/company/gleif";

export type CompanySearchResult = CompanyLookupResult & {
  /** Where the hit came from — "nav" is authoritative for adószám + address. */
  source: "nav" | "registry";
  /** Cégjegyzékszám, when the registry provides it (not an adószám). */
  registrationNumber?: string;
};

export type CompanySearchResponse = {
  results: CompanySearchResult[];
  /** "none" when no name-search provider is configured (only adószám lookup works). */
  provider: "nav-only" | "opencorporates" | "gleif";
};

const MIN_NAME_QUERY = 3;
const MAX_RESULTS = 8;

/** 8 digits (törzsszám), or the full 8-1-2 adószám, with or without dashes. */
export function looksLikeTaxNumber(query: string): boolean {
  return /^\d{8}(-?\d(-?\d{2})?)?$/.test(query.trim());
}

type OpenCorporatesCompany = {
  name?: string;
  company_number?: string;
  inactive?: boolean;
  current_status?: string | null;
  registered_address_in_full?: string | null;
  registered_address?: {
    street_address?: string | null;
    locality?: string | null;
    postal_code?: string | null;
  } | null;
};

/** Pure: OpenCorporates search payload → our result shape (active companies only). */
export function parseOpenCorporatesResults(payload: unknown): CompanySearchResult[] {
  const companies = (payload as { results?: { companies?: { company?: OpenCorporatesCompany }[] } } | null)?.results
    ?.companies;
  if (!Array.isArray(companies)) return [];
  const out: CompanySearchResult[] = [];
  for (const entry of companies) {
    const c = entry?.company;
    if (!c?.name || c.inactive === true) continue;
    const addr = c.registered_address;
    out.push({
      source: "registry",
      name: c.name,
      taxNumber: "",
      country: "HU",
      registrationNumber: c.company_number,
      zipCode: addr?.postal_code ?? undefined,
      city: addr?.locality ?? undefined,
      address: addr?.street_address ?? c.registered_address_in_full ?? undefined,
    });
  }
  return out.slice(0, MAX_RESULTS);
}

type Fetcher = (url: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

async function searchOpenCorporates(query: string, token: string, fetcher: Fetcher): Promise<CompanySearchResult[]> {
  const url =
    "https://api.opencorporates.com/v0.4/companies/search" +
    `?q=${encodeURIComponent(query)}&jurisdiction_code=hu&inactive=false&per_page=${MAX_RESULTS}` +
    `&api_token=${encodeURIComponent(token)}`;
  const res = await fetcher(url);
  if (!res.ok) return [];
  return parseOpenCorporatesResults(await res.json());
}

export async function searchHungarianCompanies(
  query: string,
  company: Company | null | undefined,
  deps: { env?: Record<string, string | undefined>; fetcher?: Fetcher; lookup?: typeof lookupCompanyCached } = {},
): Promise<CompanySearchResponse> {
  const q = query.trim();
  const env = deps.env ?? process.env;
  const lookup = deps.lookup ?? lookupCompanyCached;
  const token = env.OPENCORPORATES_API_TOKEN;
  const nameProvider = resolveNameSearchProvider(env);
  const provider: CompanySearchResponse["provider"] = nameProvider ?? "nav-only";

  if (looksLikeTaxNumber(q)) {
    const hit = await lookup(q, company);
    // The lookup answers an unknown-but-well-formed number with an empty shell — that is a miss.
    if (hit && (hit.name || hit.address || hit.city)) return { results: [{ ...hit, source: "nav" }], provider };
    return { results: [], provider };
  }

  if (q.length < MIN_NAME_QUERY || !nameProvider) return { results: [], provider };

  try {
    const fetcher: Fetcher = deps.fetcher ?? ((url, init) => fetch(url, init));
    if (nameProvider === "gleif") {
      const hits = await searchGleif(q, { fetcher, pageSize: MAX_RESULTS });
      return { results: hits.map(({ lei: _lei, ...hit }) => ({ ...hit, source: "registry" as const })), provider };
    }
    return { results: await searchOpenCorporates(q, token!, fetcher), provider };
  } catch {
    // A flaky third party must never break invoicing — behave as "no hits".
    return { results: [], provider };
  }
}
