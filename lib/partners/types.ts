// lib/partners/types.ts
// Wire types of GET /api/partners/search and POST /api/partners/resolve
// (spec 2026-12-05 §4.2). Shared by the server and the client hook, so this
// file must stay free of server-only imports.

export type RemoteSource = "network" | "directory" | "nav";

/** Fixed display order of the remote groups (own partners come first, client side). */
export const REMOTE_SOURCE_ORDER: RemoteSource[] = ["network", "directory", "nav"];

export type PartnerSearchHit = {
  source: RemoteSource;
  /** Stable React key, not a database id. */
  key: string;
  name: string;
  /** "" only for OpenCorporates hits. */
  taxNumber: string;
  city?: string;
  /** Omitted when addressHidden. */
  zipCode?: string;
  /** Omitted when addressHidden. */
  address?: string;
  country: string;
  soleProprietor?: true;
  /** The list shows the city only; the full address comes from resolve. */
  addressHidden?: true;
  /** Present when addressHidden (and a signing secret is configured). */
  pickToken?: string;
};

/** The only keys a hit may ever carry — asserted in tests. */
export const ALLOWED_HIT_KEYS: string[] = [
  "source",
  "key",
  "name",
  "taxNumber",
  "city",
  "zipCode",
  "address",
  "country",
  "soleProprietor",
  "addressHidden",
  "pickToken",
];

export type PartnerSearchGroup = { source: RemoteSource; hits: PartnerSearchHit[] };

export type PartnerSearchResponse = {
  groups: PartnerSearchGroup[];
  minChars: 3;
};

export type PartnerResolveResponse = {
  name: string;
  taxNumber: string;
  zipCode: string;
  city: string;
  address: string;
  country: string;
};
