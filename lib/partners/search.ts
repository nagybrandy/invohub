// lib/partners/search.ts
// The unified partner search behind GET /api/partners/search (spec 2026-12-05
// §4). Pure orchestration over INJECTED sources, so the tests mock them (no
// database, no NAV) and the network source ("InvoHub-felhasználók", PR 3) can
// be added as one more optional source without touching the rest.
//
// Privacy lives here, not in the component: the serializer below is the ONLY
// place a PartnerSearchHit is built, so no column outside the allow-list can
// reach a response; non-organisations are shown city-only (the full address is
// only obtainable through resolve with a viewer-bound pickToken); a query
// shorter than 3 characters, or one that is only wildcards, never reaches a
// source at all.
import type { Company } from "@/lib/companies/service";
import type { CompanyLookupResult } from "@/lib/company/lookup";
import { signPickToken } from "@/lib/partners/pick-token";
import { MIN_QUERY_CHARS, isNumericQuery, looksLikeTaxNumber, normalizePartnerQuery } from "@/lib/partners/query";
import {
  REMOTE_SOURCE_ORDER,
  type PartnerSearchGroup,
  type PartnerSearchHit,
  type PartnerSearchResponse,
  type RemoteSource,
} from "@/lib/partners/types";

export const MAX_HITS_PER_GROUP = 5;

export type DirectoryRow = {
  taxNumberBase: string;
  taxNumber: string;
  name: string;
  zipCode?: string | null;
  city?: string | null;
  address?: string | null;
  country: string;
  /** ORGANIZATION | SELF_EMPLOYED | TAXABLE_PERSON | null (unknown) */
  incorporation: string | null;
};

/** A registry (OpenCorporates or GLEIF) hit: name + address, never an adószám. */
export type RegistryRow = {
  key: string;
  name: string;
  taxNumber: "";
  city?: string;
  zipCode?: string;
  address?: string;
  country: string;
};

export type NavRow = CompanyLookupResult & { incorporation?: string | null };

export type PartnerSearchSources = {
  /** 8-digit törzsszám of every partner the account already has. */
  ownTaxBases(userId: string): Promise<Set<string>>;
  /** company_directory name search; a source should already filter to organisations. */
  directoryByName(query: string): Promise<DirectoryRow[]>;
  registryByName(query: string): Promise<RegistryRow[]>;
  /** NAV queryTaxpayer through the cached lookup. */
  nav(taxNumber: string): Promise<NavRow | null>;
  // PR 3 adds: network(query, viewerUserId): Promise<NetworkRow[]>
};

export type PartnerSearchDeps = {
  sources: PartnerSearchSources;
  /** PARTNER_PICK_TOKEN_SECRET; without it city-only hits carry no token. */
  pickSecret: string | undefined;
  now?: Date;
};

export type PartnerSearchInput = { userId: string; query: string; company: Company | null };

export type PartnerSearchOutcome =
  | { ok: true; response: PartnerSearchResponse; counts: Partial<Record<RemoteSource, number>>; normalizedQuery: string }
  | { ok: false; error: "query_too_short" };

const taxBase = (taxNumber: string) => taxNumber.replace(/\D/g, "").slice(0, 8);

function lower(text: string): string {
  return text.toLocaleLowerCase("hu");
}

/** 0 = name starts with the query, 1 = a later word does, -1 = no word-prefix match. */
function matchTier(name: string, query: string): number {
  const n = lower(name);
  const q = lower(query);
  if (n.startsWith(q)) return 0;
  if (n.split(/\s+/).some((word, i) => i > 0 && word.startsWith(q))) return 1;
  return -1;
}

function rankByName<T extends { name: string }>(rows: T[], query: string): T[] {
  return rows
    .map((row) => ({ row, tier: matchTier(row.name, query) }))
    .filter((entry) => entry.tier >= 0)
    .sort((a, b) => a.tier - b.tier || a.row.name.localeCompare(b.row.name, "hu"))
    .map((entry) => entry.row);
}

type HitFields = {
  key: string;
  name: string;
  taxNumber: string;
  city?: string | null;
  zipCode?: string | null;
  address?: string | null;
  country?: string | null;
};

/**
 * The single serializer. `fields` may be a whole database row; only the named
 * properties below are copied out.
 */
function toHit(
  source: RemoteSource,
  fields: HitFields,
  opts: { soleProprietor: boolean; viewerUserId: string; pickSecret: string | undefined; now?: Date }
): PartnerSearchHit {
  const hit: PartnerSearchHit = {
    source,
    key: fields.key,
    name: fields.name,
    taxNumber: fields.taxNumber,
    country: fields.country || "HU",
  };
  if (fields.city) hit.city = fields.city;
  if (!opts.soleProprietor) {
    if (fields.zipCode) hit.zipCode = fields.zipCode;
    if (fields.address) hit.address = fields.address;
    return hit;
  }
  hit.soleProprietor = true;
  hit.addressHidden = true;
  const base = taxBase(fields.taxNumber);
  if (opts.pickSecret && base.length === 8) {
    hit.pickToken = signPickToken({ source, taxNumberBase: base, viewerUserId: opts.viewerUserId }, opts.pickSecret, opts.now);
  }
  return hit;
}

/** Priority network > nav > directory: a törzsszám shown higher up is dropped below. Display order is unchanged. */
export function dedupeGroupsByTaxBase(groups: PartnerSearchGroup[]): PartnerSearchGroup[] {
  const priority: RemoteSource[] = ["network", "nav", "directory"];
  const seen = new Set<string>();
  const kept = new Map<RemoteSource, PartnerSearchHit[]>();
  for (const source of priority) {
    const group = groups.find((g) => g.source === source);
    if (!group) continue;
    const hits: PartnerSearchHit[] = [];
    for (const hit of group.hits) {
      const base = taxBase(hit.taxNumber);
      if (base.length === 8) {
        if (seen.has(base)) continue;
        seen.add(base);
      }
      hits.push(hit);
    }
    kept.set(source, hits);
  }
  return groups.map((g) => ({ source: g.source, hits: kept.get(g.source) ?? g.hits }));
}

export async function searchPartners(input: PartnerSearchInput, deps: PartnerSearchDeps): Promise<PartnerSearchOutcome> {
  const query = normalizePartnerQuery(input.query);
  if (query.length < MIN_QUERY_CHARS) return { ok: false, error: "query_too_short" };

  const { sources, pickSecret, now } = deps;
  const serial = { viewerUserId: input.userId, pickSecret, now };
  const groups: PartnerSearchGroup[] = [];

  if (looksLikeTaxNumber(query)) {
    // Exact adószám → NAV. The account's own partners are excluded below.
    const found = await sources.nav(query);
    if (found && found.name.trim()) {
      const base = taxBase(found.taxNumber || query);
      groups.push({
        source: "nav",
        hits: [
          toHit(
            "nav",
            { ...found, key: `nav:${base}`, taxNumber: found.taxNumber || query },
            { ...serial, soleProprietor: found.incorporation !== "ORGANIZATION" }
          ),
        ],
      });
    }
  } else if (!isNumericQuery(query)) {
    // Name search: organisations in the directory (+ the registry when configured).
    const [directoryRows, registryRows] = await Promise.all([
      sources.directoryByName(query),
      sources.registryByName(query).catch(() => [] as RegistryRow[]),
    ]);
    const organisations = directoryRows.filter((r) => r.incorporation === "ORGANIZATION");
    const directoryHits = rankByName(organisations, query).map((r) =>
      toHit("directory", { ...r, key: `directory:${r.taxNumberBase}` }, { ...serial, soleProprietor: false })
    );
    const registryHits = rankByName(registryRows, query).map((r) =>
      toHit("directory", r, { ...serial, soleProprietor: false })
    );
    groups.push({ source: "directory", hits: [...directoryHits, ...registryHits] });
  }
  // A purely numeric query that is not a full adószám matches nothing (never a prefix).

  const own = groups.length > 0 ? await sources.ownTaxBases(input.userId) : new Set<string>();
  const withoutOwn = groups.map((g) => ({
    source: g.source,
    hits: g.hits.filter((h) => !own.has(taxBase(h.taxNumber)) || taxBase(h.taxNumber).length < 8),
  }));

  const result = dedupeGroupsByTaxBase(withoutOwn)
    .map((g) => ({ source: g.source, hits: g.hits.slice(0, MAX_HITS_PER_GROUP) }))
    .filter((g) => g.hits.length > 0)
    .sort((a, b) => REMOTE_SOURCE_ORDER.indexOf(a.source) - REMOTE_SOURCE_ORDER.indexOf(b.source));

  const counts: Partial<Record<RemoteSource, number>> = {};
  for (const g of result) counts[g.source] = g.hits.length;
  return { ok: true, response: { groups: result, minChars: 3 }, counts, normalizedQuery: query };
}
