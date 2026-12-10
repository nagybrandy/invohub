# Free company-data source: GLEIF for name search (C4, interim)

Date: 2026-12-10. Status: accepted (code merged off by default).

## Context

C4 of `docs/plans/2026-12-04-webshop-plugins-and-company-import.md` was to wire
a licensed provider (Opten, Céginformáció.hu, CompanyWall, Bisnode). The owner
has no contract and asked to try a free source first.

## Options checked (2026-12-10)

| Source | Free | Bulk / reuse allowed | Adószám | Verdict |
|---|---|---|---|---|
| NAV queryTaxpayer | yes | per number only | yes | Already used (lookup, C1 sweep). |
| e-cegjegyzek.hu free service | yes | **no**: 47/2007. IRM rendelet excludes obtaining all or a large part of the register; machine (XML) access is paid and contract-based | yes, per company | Not usable for bulk or automated search. |
| NAV KOMA / other NAV public lists | yes | lookup or group check by adószám | input only | No names to search by; negative lists unsuitable. |
| EU VIES | yes | per number only | input only | Adds nothing over NAV for HU. |
| OpenCorporates | key needed; commercial use is paid | ODbL share-alike | no | Already wired (OPENCORPORATES_API_TOKEN). |
| **GLEIF LEI data** | **yes, no key** | **CC0** ([terms](https://www.gleif.org/en/meta/lei-data-terms-of-use)) | only ~224 NAV-registered entities | **Chosen for name search.** |

No free official bulk feed of the Hungarian company register was found (no
company-register high-value dataset API from the IM / Céginformációs Szolgálat).

GLEIF on 2026-12-10: 26,590 Hungarian entities, nearly all with cégjegyzékszám
(registration authority RA000391), name, registered address and status; 224
with an adószám (RA001117). That is a small share of all Hungarian companies
(only entities that hold an LEI), so it helps name search but cannot fill the
adószám-keyed `company_directory` (a GLEIF bulk import would add ~224 rows, so
it was not built).

## Decision

- `lib/company/gleif.ts`: free name search against `api.gleif.org`, active HU
  entities only; sole proprietors dropped (category `SOLE_PROPRIETOR` or "e.v."
  / "egyéni vállalkozó" in the name). Hits carry name, address and
  cégjegyzékszám; the user completes the adószám, which NAV verifies.
- Used by both name-search seams (`lib/company/search.ts` for the assistant,
  `lib/partners/registry.ts` for the partner field). OpenCorporates wins when
  its token is set.
- **Off by default.** `COMPANY_NAME_SEARCH_PROVIDER=gleif` turns it on. The
  typed search text goes to GLEIF (Basel, Switzerland), so the privacy notice
  must name GLEIF before it is switched on in production (owner sign-off).

## Still open

- A licensed provider (or a future free register API) remains the only way to
  pre-fill the directory with adószám for most companies.
- EV data stays out unless the lawyer signs off.
