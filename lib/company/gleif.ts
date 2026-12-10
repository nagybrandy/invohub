// lib/company/gleif.ts
// Free company name search from GLEIF, the Global LEI Foundation (Basel).
//
// Why GLEIF: it is the only free, keyless source of Hungarian company data we
// found whose terms allow reuse in a SaaS. The LEI data is CC0
// (https://www.gleif.org/en/meta/lei-data-terms-of-use, checked 2026-12-10).
// The free e-cegjegyzek.hu service excludes obtaining all or a large part of
// the register (47/2007. IRM rendelet), NAV has no name search, and the KOMA /
// VIES services are per-number checks.
//
// Limits: only entities that hold an LEI are in it (about 26,600 Hungarian
// entities on 2026-12-10, a small share of all companies). Hits carry name,
// registered address and cégjegyzékszám but usually NOT the adószám; only
// NAV-registered entities (registeredAs in 8-1-2 form, about 220) carry one.
// The user completes the adószám, which the NAV lookup then verifies.
//
// Off by default: the typed search text goes to GLEIF, so the owner turns it on
// (COMPANY_NAME_SEARCH_PROVIDER=gleif) once the privacy notice names GLEIF.
// Sole proprietors are dropped (EV data needs the lawyer's sign-off).

export type GleifCompany = {
  lei: string;
  name: string;
  /** Adószám only when GLEIF has it in 8-1-2 form; otherwise "". */
  taxNumber: string;
  /** Cégjegyzékszám (not an adószám). */
  registrationNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country: "HU";
};

export type NameSearchProvider = "opencorporates" | "gleif";

type Env = Record<string, string | undefined>;
type Fetcher = (url: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const GLEIF_RECORDS_URL = "https://api.gleif.org/api/v1/lei-records";
const TAX_NUMBER = /^\d{8}-\d-\d{2}$/;
const REGISTRATION_NUMBER = /^\d{2}-\d{2}-\d{6}$/;
// "e.v.", "ev.", "EV" as a word, or "egyéni vállalkozó" in the name.
const SOLE_PROPRIETOR_NAME = /(^|[\s,.])e\.?\s?v\.?($|[\s,])|egy[ée]ni\s+v[áa]llalkoz[óo]/i;

/** Which name-search provider is on. OpenCorporates (paid key) wins when configured. */
export function resolveNameSearchProvider(env: Env = process.env): NameSearchProvider | null {
  if (env.OPENCORPORATES_API_TOKEN) return "opencorporates";
  if (env.COMPANY_NAME_SEARCH_PROVIDER?.trim().toLowerCase() === "gleif") return "gleif";
  return null;
}

export function buildGleifSearchUrl(query: string, pageSize: number): string {
  const params = new URLSearchParams({
    "filter[fulltext]": query,
    "filter[entity.legalAddress.country]": "HU",
    "filter[entity.status]": "ACTIVE",
    "page[size]": String(pageSize),
  });
  return `${GLEIF_RECORDS_URL}?${params.toString()}`;
}

type GleifEntity = {
  legalName?: { name?: string } | null;
  legalAddress?: { addressLines?: string[] | null; city?: string | null; country?: string | null; postalCode?: string | null } | null;
  registeredAs?: string | null;
  category?: string | null;
  status?: string | null;
};

/** Pure: GLEIF lei-records payload → active Hungarian organisations. */
export function parseGleifResults(payload: unknown): GleifCompany[] {
  const data = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: GleifCompany[] = [];
  for (const item of data) {
    const attributes = (item as { id?: string; attributes?: { lei?: string; entity?: GleifEntity } } | null)?.attributes;
    const entity = attributes?.entity;
    const name = entity?.legalName?.name?.trim();
    if (!entity || !name) continue;
    if (entity.status !== "ACTIVE") continue;
    if (entity.legalAddress?.country !== "HU") continue;
    if (entity.category === "SOLE_PROPRIETOR" || SOLE_PROPRIETOR_NAME.test(name)) continue;

    const registeredAs = entity.registeredAs?.trim() ?? "";
    const addr = entity.legalAddress;
    const street = (addr.addressLines ?? []).filter(Boolean).join(", ").trim();
    out.push({
      lei: attributes?.lei ?? (item as { id?: string }).id ?? "",
      name,
      taxNumber: TAX_NUMBER.test(registeredAs) ? registeredAs : "",
      registrationNumber: REGISTRATION_NUMBER.test(registeredAs) ? registeredAs : undefined,
      zipCode: addr.postalCode?.trim() || undefined,
      city: addr.city?.trim() || undefined,
      address: street || undefined,
      country: "HU",
    });
  }
  return out;
}

/** Name search at GLEIF. A flaky third party must never break invoicing: errors mean "no hits". */
export async function searchGleif(
  query: string,
  deps: { fetcher?: Fetcher; pageSize?: number } = {},
): Promise<GleifCompany[]> {
  const pageSize = deps.pageSize ?? 8;
  try {
    const fetcher: Fetcher = deps.fetcher ?? ((url, init) => fetch(url, init));
    const res = await fetcher(buildGleifSearchUrl(query, pageSize), {
      headers: { Accept: "application/vnd.api+json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    return parseGleifResults(await res.json()).slice(0, pageSize);
  } catch {
    return [];
  }
}
