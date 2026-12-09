# Partner field: automatic partner saving + one unified search

Date: 2026-12-05 · Status: spec for build · Owner requirements: 2026-12-05
Design: Claude Design canvas `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row
"Partnermező — automatikus mentés és egységes keresés" (boards
`PartnerField`, `PartnerFieldMobile`, `PartnerFieldStates`, `PartnerAutosave`,
`PartnerPrivacySetting`, `PartnerPrivacySettingMobile`).

## 1. Goal

1. Issuing an invoice saves its buyer to the account's partners, with no extra
   step, deduplicated, and kept up to date.
2. The composer's partner field searches four sources and shows the results in
   groups: own partners, other InvoHub users' public company profiles, the
   shared `company_directory`, and NAV queryTaxpayer for an adószám.
3. Cross-account results never expose personal data. Every privacy rule is
   enforced on the server; the client only renders what it is given.

Out of scope: a browsable partner network, "who looked me up" views, merging
existing duplicate partners, marketing copy (nothing about a partner network
may appear in `marketing/` before PR 3 ships and is signed off).

## 2. What exists today (origin/main)

- `components/invoices/composer/StepPartner.tsx` + `PartnerPicker.tsx`: saved
  partners are filtered client-side from the loaded `clients` list;
  `useCompanySearch` calls `GET /api/company/search` (`lib/company/search.ts`:
  adószám → `lookupCompanyCached` → NAV; name → OpenCorporates only if a token
  is set). Picking a company hit fills the form but is **not** persisted
  (`handleCreateNewClient` is composer-local).
- `client` table: `name, email, taxNumber, euVatNumber, address, city,
  zipCode, country, partyType ("company" | "private_person" | null)`.
- `invoice` carries its own buyer snapshot (`clientName`, `clientTaxNumber`,
  `clientZipCode`, `clientCity`, `clientAddress`, `clientCountry`,
  `clientEuVatNumber`) and a nullable `clientId`.
- `upsertInvoice` in `lib/invoices/service.ts` is the single finalize choke
  point (`needsNumberAssignment(data)` branch). `finalizeInvoice`, POST/PATCH
  `/api/invoices`, `createInvoiceFromPayload`
  (`lib/invoices/create-from-payload.ts`, used by `app/api/v1/invoices+api.ts`
  and the webshop path), finalize-on-send and `createStornoInvoice` all go
  through it.
- `company_directory` (`lib/company/directory.ts`) caches NAV answers by
  törzsszám. It does not store whether the taxpayer is an organisation or a
  sole proprietor.
- `lib/api/rate-limit.ts`: in-memory, per-process fixed window. No audit table.
- `company.taxMode`: `kata | atalanyado | vszja | tao | kiva | null`.

## 3. Auto-save

### 3.1 Where it hooks

New module `lib/clients/auto-save.ts`:

```ts
export type PartnerAutoSaveResult =
  | { action: "created" | "updated"; clientId: string; changed: ("name" | "address" | "taxNumber")[] }
  | { action: "unchanged"; clientId: string }
  | { action: "skipped"; reason: "proforma" | "storno" | "modify" | "no_name" };

export async function autoSavePartnerForInvoice(userId: string, invoice: Invoice): Promise<PartnerAutoSaveResult>;
```

Call it from `upsertInvoice`, in the `needsNumberAssignment` branch only,
**after** `runInTransaction` has committed. It runs inside `try/catch`; a
failure is logged and never fails or rolls back issuance (the gapless-number
transaction is not widened). Because it sits in the choke point, the composer,
`finalizeInvoice`, finalize-on-send, `createInvoiceFromPayload` (v1 API,
webshop, bulk) are all covered with one hook. Drafts never save a partner.

`userId` is the same account id `upsertInvoice` already receives (the active
workspace account), so partners land in the account that issued the invoice.

After a create/update it sets `invoice.client_id` to the partner when it is
null or points elsewhere. This is a link, not invoice content; the builder
must check that the finalized-invoice lock allows this one-column update and
use a narrow `UPDATE invoice SET client_id` rather than `writeInvoiceRows`.

`upsertInvoice` returns the result as a transient, non-persisted
`partnerAutoSave` field on the returned `Invoice`. Session routes
(`app/api/invoices*`) pass it through so the composer can show the toast. The
public v1 response shape is unchanged.

### 3.2 Document types

| Document | Behaviour |
|---|---|
| invoice (számla), advance/final invoice | save or update |
| proforma (díjbekérő) | **skip**. The partner is saved when the proforma is converted and that invoice is issued. |
| storno | skip. It copies the original's buyer, which was saved at the original's issuance; running again could overwrite newer partner data with old. |
| modify (helyesbítő) | skip create/update, same reason. Link `clientId` only if the original has one. (Open question 3.) |
| receipt (nyugta) | not affected, no buyer |

### 3.3 Dedupe key

New pure module `lib/clients/dedupe.ts`, `partnerDedupeKey(input): string | null`:

1. Hungarian adószám present and parseable (`parseHungarianTaxNumber`):
   `tax:<8-digit törzsszám>`. Companies and EVs both use this. The VAT code and
   county code are ignored for matching.
2. Else EU VAT number present: `eu:<uppercased, non-alphanumerics stripped>`.
3. Else (private person, or an organisation with no tax id):
   `na:<norm(name)>|<norm(zip city address country)>`. `norm` = lower-case,
   NFKD with diacritics removed, punctuation removed, whitespace collapsed,
   common street-type abbreviations unified (`u.` → `utca`, `krt.` → `korut`).
4. Empty name → `null` → skipped (`no_name`).

Schema (additive): `client.dedupe_key text` nullable, index
`client_user_dedupe_key_idx (user_id, dedupe_key)`. Not unique: existing
accounts may already hold duplicates and a unique index would fail the push.
A one-off script `scripts/backfill-client-dedupe-keys.mjs` fills the column;
`createClient`/`updateClient` maintain it from then on. No merging of existing
duplicates.

### 3.4 Resolution order

1. **Linked partner.** If `invoice.clientId` names a partner of this account:
   - both have a tax key and the keys are equal → target;
   - both have a tax key and they differ → not the same partner (the user
     picked A and retyped B). Go to step 2;
   - no tax key on the invoice side → target if `norm(name)` **or**
     `norm(address)` still matches the saved row (one of them was edited).
     If both differ, go to step 2.
2. **Key lookup.** Oldest partner of the account with the same `dedupe_key`.
3. **Create** a new partner. `partyType`: `private_person` when there is no tax
   id and the composer marked the buyer private; otherwise inferred the way
   `lib/nav/customer.ts` already infers it.

Concurrency: take `pg_advisory_xact_lock(hashtext(userId || key))` around
steps 2–3 so two simultaneous finalizations create one partner.

### 3.5 Update rules ("name or address changed")

When a target exists, compare the invoice snapshot with the saved row:

- `name`, `zipCode`, `city`, `address`, `country`: overwrite when the
  normalized values differ and the invoice value is non-empty.
- `taxNumber`: upgrade 8 digits to the full 8-1-2 form; never replace a
  different törzsszám (that is a different partner by definition).
- `euVatNumber`: fill when empty.
- **Never blank a saved field** from an empty invoice field. `email` is filled
  only when the saved one is empty. `partyType` is set only when null.
- Nothing changed → `unchanged`, no write, no toast.

### 3.6 Edge cases

- **Partner edited on the invoice.** Covered by 3.4/3.5: the saved partner
  follows the invoice, because the issued invoice is the latest thing the user
  confirmed. The toast names the change and links to the partner so a
  one-off edit can be reverted there.
- **Missing adószám, company.** Falls to `eu:` or `na:` keys. If a later
  invoice to the same name+address carries an adószám, step 2 misses on the
  tax key; add a secondary lookup on the `na:` key that only matches rows
  with **no** tax number, then upgrades that row (sets the tax number and
  re-keys it).
- **Private person.** Saved with `partyType = "private_person"`, `na:` key.
  Stays in this account only; see 4.4.
- **Same name, different address, no tax id.** Two partners. Correct: they
  may be two people.
- **Picked from network/directory/NAV.** Nothing is saved at pick time; the
  buyer is saved at issuance like any other.
- **v1/webshop buyers without address** (if the payload allows it): still
  saved by name key; address is filled by a later invoice.
- **Deleted partner.** `clientId` is `set null` on delete, so the next invoice
  recreates the partner. Accepted.

### 3.7 UI feedback (board `PartnerAutosave`)

- Toast (`components/ui/toast`), `created` and `updated` only, with a
  "Megnyitás" action to the partner. Private person variant says only the
  user's account sees it.
- Inline note on the post-issue screen for `created`.
- Filled partner card in the composer shows "Kiállításkor automatikusan
  elmentjük a partnereid közé." for a buyer that is not yet a saved partner
  and the document is not a proforma.

## 4. Unified search

### 4.1 Sources and who serves them

| Group (order) | Source | Served by | Min query |
|---|---|---|---|
| Saját partnereim | `client` rows of the account, incl. private persons | client-side filter of the loaded list, as today (instant, works offline and when rate limited) | 1 char |
| InvoHub-felhasználók | `company` rows of other accounts that are effectively visible (4.3) | server | 3 chars |
| Cégadatbázis | `company_directory` organisations (+ OpenCorporates when configured) | server | 3 chars |
| NAV adózói nyilvántartás | `lookupCompanyCached` when `looksLikeTaxNumber(q)` | server | full adószám |

With an empty query the field shows "Legutóbb számlázva" from own partners
only. The server never answers an empty or short query with data.

### 4.2 API

`GET /api/partners/search?q=<text>` (`app/api/partners/search+api.ts`,
`requireSession`). Logic in `lib/partners/search.ts` with injected sources so
tests mock `@/db`. `GET /api/company/search` stays until the composer has
switched, then is removed in PR 2.

```ts
type RemoteSource = "network" | "directory" | "nav";
type PartnerSearchHit = {
  source: RemoteSource;
  key: string;                 // stable React key, not a database id
  name: string;
  taxNumber: string;           // "" only for OpenCorporates hits
  city?: string;
  zipCode?: string;            // omitted when addressHidden
  address?: string;            // omitted when addressHidden
  country: string;
  soleProprietor?: true;
  addressHidden?: true;        // list shows the city only
  pickToken?: string;          // present when addressHidden
};
type PartnerSearchResponse = {
  groups: { source: RemoteSource; hits: PartnerSearchHit[] }[];  // fixed order, empty groups omitted
  minChars: 3;
};
// 400 { error: "query_too_short", minChars: 3 }
// 429 { error: "rate_limited", retryAfterSeconds } + Retry-After header
```

`POST /api/partners/resolve { pickToken }` → `{ name, taxNumber, zipCode,
city, address, country }`. This is the only way to obtain an EV's full
address. `pickToken` is an HMAC-signed, 10-minute token over
`{ source, taxNumberBase, viewerUserId }`; it is bound to the viewer, carries
no database id, and resolve re-checks visibility at resolve time (a profile
switched off after the search resolves to 404).

Both responses send `Cache-Control: no-store`.

### 4.3 Server-side privacy enforcement

All of this lives in `lib/partners/visibility.ts` + `lib/partners/search.ts`,
not in the component.

1. **Field allow-list.** The network query selects only `name, taxNumber,
   zipCode, city, address, country, taxMode, partnerSearchVisibility` from
   `company`. A single serializer builds `PartnerSearchHit`; nothing else can
   reach the response. `email`, `invoiceEmailTo/Cc`, `bankAccount`, phone,
   `userId`, `company.id`, NAV credentials are never selected.
2. **Effective visibility** (pure function):
   - `partnerSearchVisibility = "visible"` → visible;
   - `"hidden"` → hidden;
   - `null` → visible only when `taxMode ∈ {tao, kiva}` (a company). EV tax
     modes (`kata`, `atalanyado`, `vszja`) and unknown (`null`) default to
     hidden. Unknown is treated as EV: the strict side.
   The same predicate is expressed in SQL in the `WHERE` clause so hidden
   rows are never loaded.
3. **Sole proprietor = city only.** `soleProprietor` is true when `taxMode` is
   an EV mode or unknown. For those hits the serializer drops `zipCode` and
   `address`, sets `addressHidden`, and issues a `pickToken`.
4. **Private persons never cross accounts.** The server sources are `company`
   (account profiles), `company_directory` and NAV. The `client` table is
   never read for another account; own partners are not served by this
   endpoint at all.
5. **Own account excluded** from the network group; rows without a valid
   adószám or with an empty name are excluded.
6. **Directory group shows organisations only.** NAV also answers for EVs, so
   `company_directory` can hold EVs who never opted in. Add nullable
   `company_directory.incorporation` (`ORGANIZATION | SELF_EMPLOYED |
   TAXABLE_PERSON`), parsed from the queryTaxpayer response in
   `lib/company/lookup.ts` and saved by `directory.save`. Name search returns
   rows with `incorporation = 'ORGANIZATION'` only. Rows with another or
   unknown value are reachable only through an exact adószám (the NAV group),
   and there a non-organisation is shown city-only with a `pickToken`.
7. **No listing.** Minimum 3 characters after trimming and normalization
   (whitespace and `%`/`_` wildcards stripped, so `"   "` or `"%%%"` is too
   short). Name match is **word-prefix** (`name ILIKE q || '%'` or
   `ILIKE '% ' || q || '%'`), not arbitrary substring. Numeric queries match
   only as a complete 8-digit törzsszám, never as a prefix. At most 5 hits
   per group, no pagination, no offset, no total count.
8. **Immediate removal.** The network group is a live query on `company`; no
   search index, no cache, `no-store`. Switching the setting off takes effect
   on the next request. Account deletion cascades the `company` row. The
   client drops cached remote hits on blur and never persists them.

### 4.4 Ranking, grouping, dedupe

- Group order is fixed: own → network → directory → NAV. Empty groups are not
  rendered.
- Inside a group: exact adószám match, then name starts-with, then
  word-prefix; ties by `hu` collation. Own partners: most recently updated
  first within a tier.
- Dedupe by törzsszám with priority own > network > NAV > directory: a hit
  already present in a higher group is dropped (the server receives nothing
  about own partners, so it excludes the account's own partner tax bases
  itself with one query on `client`).
- When a network hit's törzsszám also exists in `company_directory`, the
  displayed name and address come from the directory row (NAV is
  authoritative; this also blunts impersonation through a self-typed
  profile).
- "+ Új partner: „…”" is always the last row.

### 4.5 Rate limit

Per signed-in account, not per IP:

- search: 30 requests / minute and 600 / day;
- resolve: 20 / 10 minutes and 100 / day.

`checkRateLimit` (in-memory) is the cheap first gate. Because it is
per-process and the app runs on serverless instances, the limit of record is
a count on the audit table (`viewer_user_id`, `action`, `created_at` index).
On limit: 429 with `Retry-After`; the UI keeps own-partner search working and
shows the "Túl sok keresés" hint. Client side: 300 ms debounce, abort the
in-flight request on a new keystroke, no request under 3 characters.

### 4.6 Audit

New table `partner_search_audit` (additive):

| column | note |
|---|---|
| `id` text pk | |
| `viewer_user_id` text, fk user, on delete cascade | who searched |
| `action` text | `search` \| `resolve` \| `rate_limited` |
| `query` text | normalized, truncated to 64 chars; null for resolve |
| `source` text | resolve only |
| `target_tax_base` text | resolve only; a public identifier, not an account id |
| `result_counts` text | json, e.g. `{"network":2,"directory":1}` |
| `created_at` timestamp | index `(viewer_user_id, action, created_at)` |

Written for every server search and resolve, awaited (a failed audit write
fails the request: no unaudited cross-account read). Retention 90 days, purged
by the existing cron surface. No IP or user agent is stored.

## 5. Profile visibility

- Schema (additive): `company.partner_search_visibility text` nullable
  (`"visible" | "hidden" | null`). Null means "follow the default for my
  kind", which gives companies opt-out and EVs opt-in without a backfill, and
  flips the default safely if an account later changes `taxMode`.
- Read model: `Company.partnerSearchVisible: boolean` (effective) and
  `partnerSearchVisibilityExplicit: boolean`. Write: `PATCH` on the existing
  company settings route with `partnerSearchVisible: boolean`, stored as an
  explicit value.
- UI: card "Partnerkeresés" on `app/(app)/settings/company.tsx` (boards
  `PartnerPrivacySetting*`): switch, explainer, and a live "Így jelensz meg
  másoknál" preview row rendered by the same row component the composer uses
  (EV: city only). Saves immediately on toggle (no SaveBar), with an
  `aria-live` confirmation.
- A profile without a valid adószám shows the switch disabled with the reason.

## 6. Composer UI (boards `PartnerField*`, `PartnerFieldStates`)

- `PartnerPicker` keeps its field and overlay; entries become grouped. New
  hook `hooks/usePartnerSearch.ts` replaces `useCompanySearch` in
  `StepPartner`.
- States: empty (recent own partners + 3-character hint), 1–2 characters (own
  only), loading (own results immediately, skeleton rows for remote groups),
  NAV hit, no results, EV city-only row with lock line, filled, rate limited,
  remote error with retry. Remote failure never blocks own partners or manual
  entry.
- Picking a hit with `pickToken` calls resolve, then fills the form; while it
  resolves the row shows a spinner; on failure the name and adószám are
  filled and the address is left for the user with an inline message.
- The filled card shows the source chip and never shows fields the search did
  not return (e-mail is the user's to type).
- Web rules from AGENTS.md apply: `className` only, `webDomProps`, no style
  arrays; no `ListEmptyComponent` element.

## 7. Accessibility

- ARIA 1.2 combobox: the input has `role="combobox"`, `aria-expanded`,
  `aria-controls` (listbox id), `aria-autocomplete="list"`,
  `aria-activedescendant`; focus never leaves the input.
- Popup `role="listbox"` with an accessible name; each group `role="group"`
  with `aria-labelledby` its header; rows `role="option"` with
  `aria-selected`; headers and hints are not options.
- Keys: ArrowDown/ArrowUp move over options and skip headers, Home/End jump,
  Enter picks, Escape closes and keeps the text, Tab closes without picking.
- One polite live region (`role="status"`) announces "Keresés…", the result
  count with group count, "Nincs találat", and the rate-limit message.
- The EV lock line is part of the option's accessible name ("…, Győr, a
  teljes cím kiválasztás után jelenik meg").
- Targets: option rows ≥ 56 px, clear button 44×44, "+ Új partner" 48 px,
  switch hit area 52×44. Visible focus ring `#3F6BC4`, 2 px.
- Switch: `role="switch"`, `aria-checked`, labelled by the setting text,
  described by the explainer.
- Toast: `role="status"`, does not move focus, stays ≥ 6 s, action reachable
  by keyboard; the inline note carries the same information.
- Colour is never the only signal: source chips have text, the active row has
  a background plus `aria-selected`. Text contrast ≥ 4.5:1.
- Native: `accessibilityRole`/`accessibilityState` equivalents.

## 8. i18n keys

Under `invoices.partnerSearch`, `invoices.partnerAutoSave`,
`settingsPages.partnerVisibility` in `lib/i18n/locales/hu.ts` and `en.ts`.

| key | hu | en |
|---|---|---|
| `partnerSearch.groupOwn` | Saját partnereim | My partners |
| `partnerSearch.groupNetwork` | InvoHub-felhasználók | InvoHub users |
| `partnerSearch.groupNetworkNote` | nyilvános cégadatok | public company data |
| `partnerSearch.groupDirectory` | Cégadatbázis | Company directory |
| `partnerSearch.groupNav` | NAV adózói nyilvántartás | NAV taxpayer registry |
| `partnerSearch.groupNavNote` | hivatalos adat | official data |
| `partnerSearch.chipSaved` | Mentett | Saved |
| `partnerSearch.chipOnlyYou` | Csak te látod | Only you see this |
| `partnerSearch.privatePerson` | Magánszemély | Private person |
| `partnerSearch.minCharsHint` | Írj be legalább 3 karaktert a kereséshez. | Type at least 3 characters to search. |
| `partnerSearch.oneMoreChar` | Még {{count}} karakter, és a többi forrásban is keresünk. | {{count}} more character and we search the other sources too. |
| `partnerSearch.taxNumberHint` | Adószámmal (8 számjegy) a NAV adózói nyilvántartásában is keresünk. | With a tax number (8 digits) we also search the NAV taxpayer registry. |
| `partnerSearch.addressAfterPick` | A teljes cím kiválasztás után jelenik meg | The full address appears after you pick this partner |
| `partnerSearch.noResultsTitle` | Nincs találat erre: „{{query}}” | No results for "{{query}}" |
| `partnerSearch.noResultsBody` | Próbáld az adószámmal, vagy vedd fel új partnerként. | Try the tax number, or add a new partner. |
| `partnerSearch.newPartner` | Új partner: „{{query}}” | New partner: "{{query}}" |
| `partnerSearch.rateLimited` | Túl sok keresés rövid idő alatt. A saját partnereid között tovább kereshetsz; a többi forrás {{seconds}} másodperc múlva újra elérhető. | Too many searches in a short time. You can keep searching your own partners; the other sources are back in {{seconds}} seconds. |
| `partnerSearch.remoteError` | A külső keresés most nem érhető el. | External search is unavailable right now. |
| `partnerSearch.retry` | Újra | Retry |
| `partnerSearch.resolveFailed` | A címet nem sikerült betölteni. Írd be kézzel. | We could not load the address. Please type it in. |
| `partnerSearch.announceResults` | {{count}} találat, {{groups}} csoportban | {{count}} results in {{groups}} groups |
| `partnerSearch.sourceNetwork` | InvoHub-felhasználó | InvoHub user |
| `partnerSearch.clear` | Partner törlése | Clear partner |
| `partnerSearch.editDetails` | Adatok szerkesztése | Edit details |
| `partnerSearch.pickAnother` | Másik partner | Choose another partner |
| `partnerAutoSave.willSave` | Kiállításkor automatikusan elmentjük a partnereid közé. | We save this partner automatically when you issue the invoice. |
| `partnerAutoSave.createdTitle` | {{name}} elmentve | {{name}} saved |
| `partnerAutoSave.createdBody` | Bekerült a partnereid közé. | Added to your partners. |
| `partnerAutoSave.createdPrivateBody` | Magánszemély: csak a te fiókodban látszik. | Private person: visible only in your account. |
| `partnerAutoSave.updatedTitle` | {{name}} frissítve | {{name}} updated |
| `partnerAutoSave.updatedAddress` | Új cím: {{address}} | New address: {{address}} |
| `partnerAutoSave.updatedName` | Új név: {{name}} | New name: {{name}} |
| `partnerAutoSave.inlineNote` | {{name}} bekerült a partnereid közé. Legközelebb elég a nevét elkezdeni. | {{name}} is now in your partners. Next time just start typing the name. |
| `partnerAutoSave.open` | Megnyitás | Open |
| `partnerAutoSave.openPartner` | Partner megnyitása | Open partner |
| `partnerVisibility.title` | Partnerkeresés | Partner search |
| `partnerVisibility.subtitle` | Ki találhat rád, amikor számlát állít ki. | Who can find you when they issue an invoice. |
| `partnerVisibility.toggle` | Megjelenhet a profilom a partnerkeresésben | My profile may appear in partner search |
| `partnerVisibility.on` | Bekapcsolva | On |
| `partnerVisibility.off` | Kikapcsolva | Off |
| `partnerVisibility.companyHelp` | Cégként alapból megjelensz, így a partnereid gyorsabban állíthatnak ki neked számlát. Bármikor kikapcsolhatod. | As a company you appear by default, so partners can invoice you faster. You can turn this off at any time. |
| `partnerVisibility.evHelp` | Egyéni vállalkozóként alapból nem jelensz meg. Akkor kapcsold be, ha szeretnéd, hogy a partnereid név vagy adószám alapján megtaláljanak. | As a sole proprietor you do not appear by default. Turn this on if you want partners to find you by name or tax number. |
| `partnerVisibility.previewLabel` | Így jelensz meg másoknál | How others see you |
| `partnerVisibility.hiddenNow` | Most nem jelensz meg mások keresésében. | You do not appear in other people's searches. |
| `partnerVisibility.seenCompany` | Amit mások látnak: a cégnév, az adószám és a székhely címe. Ezek nyilvános cégadatok. | What others see: company name, tax number and registered address. These are public company data. |
| `partnerVisibility.seenEv` | Amit mások látnak: a neved, az adószámod és a város. A teljes címed csak akkor jelenik meg, ha valaki kiválaszt, hogy számlát állítson ki neked. | What others see: your name, tax number and city. Your full address appears only when someone picks you to issue an invoice. |
| `partnerVisibility.neverShown` | Amit soha nem mutatunk: telefonszám, e-mail-cím, bankszámlaszám. | What we never show: phone number, e-mail address, bank account number. |
| `partnerVisibility.noListing` | Nincs böngészhető lista: csak az talál rád, aki legalább 3 karaktert beír a nevedből vagy az adószámodból. | There is no list to browse: you are found only by someone who types at least 3 characters of your name or tax number. |
| `partnerVisibility.immediate` | Kikapcsolás után azonnal eltűnsz a keresésből. A fiókod törlésekor is. | After you turn it off you leave search immediately. The same happens when your account is deleted. |
| `partnerVisibility.needsTaxNumber` | Előbb add meg az adószámodat a cégadatoknál. | Add your tax number in company details first. |
| `partnerVisibility.saved` | Beállítás mentve | Setting saved |

Run the `i18n-sync` skill after adding them.

## 9. Tests (all mock `@/db`; no live Postgres, no NAV production)

Auto-save, `lib/clients/dedupe.test.ts`, `lib/clients/auto-save.test.ts`,
`lib/invoices/service` tests:

1. `partnerDedupeKey`: 8-digit, 8-1-2 with and without dashes give the same
   `tax:` key; EU VAT key; name+address key ignores case, accents, punctuation
   and `u.`/`utca`; empty name → null.
2. Issuing an invoice for a new company creates one partner and links
   `clientId`.
3. Second invoice, same törzsszám with a different VAT/county code → no second
   partner.
4. Same törzsszám, new address → partner updated, `changed` contains
   `address`; new name → `name`.
5. Private person: same name + address twice → one partner; same name,
   different address, no link → two partners.
6. Linked private person with an edited address → the linked row is updated.
7. Linked partner A, invoice retyped with B's adószám → A untouched, B created.
8. Empty invoice e-mail or address never blanks saved values.
9. Proforma finalize → no partner written; converting it and issuing the
   invoice → partner written.
10. Storno and modify → no create/update.
11. Draft save → no partner written.
12. Auto-save throwing → invoice is still issued and numbered; error logged.
13. `createInvoiceFromPayload` (v1) finalizing → partner saved; v1 response
    has no `partnerAutoSave` field.
14. Name-keyed partner later invoiced with an adószám → same row upgraded.
15. Two concurrent finalizations for the same new buyer → one partner.

Search and privacy, `lib/partners/visibility.test.ts`,
`lib/partners/search.test.ts`, route tests:

16. Effective visibility matrix: every `taxMode` × `null | visible | hidden`.
17. **EV without opt-in is not returned** by name or by exact adószám in the
    network group.
18. EV with opt-in: hit has `city`, `addressHidden`, `pickToken`, and no
    `zipCode`/`address` keys.
19. Company default (null + `tao`/`kiva`) is returned; explicit `hidden` is not.
20. Unknown `taxMode` + null visibility is not returned.
21. **Private person saved in account A is never returned to account B**: the
    network source does not query `client`; assert with a spy that no `client`
    read happens for another user id.
22. **Empty query returns no data**: `""`, whitespace, 1–2 characters, `"%%%"`,
    `"___"` → 400 and no source is called.
23. Numeric query shorter than 8 digits does not match tax numbers by prefix.
24. Name match is word-prefix: "ovács" does not find "Kovács".
25. Response key allow-list: every hit's keys ⊆ the documented set; a fixture
    company with e-mail, bank account and NAV credentials leaks none of them
    (assert on the serialized JSON string).
26. Own account's company is excluded; hits already saved as own partners are
    excluded.
27. At most 5 per group; no pagination parameter is honoured.
28. Toggle off → the very next search omits the profile; resolve with a token
    issued before the toggle → 404.
29. Deleted account (company row gone) → not returned, token resolves 404.
30. `pickToken`: tampered, expired, or used by another user → 403.
31. Directory name search returns only `incorporation = ORGANIZATION`; unknown
    and `SELF_EMPLOYED` rows only via exact adószám, city-only.
32. Dedupe priority and "directory data wins for display" on a shared törzsszám.
33. Rate limit: request 31 in a minute → 429 with `Retry-After`; counted per
    account across simulated instances (audit-table count).
34. Audit: one row per search and per resolve with the right action; audit
    write failure → request fails, no data returned.
35. Unauthenticated → 401 on both routes.
36. Responses carry `Cache-Control: no-store`.

UI, `components/invoices/composer/PartnerPicker.test.tsx`,
`hooks/usePartnerSearch.test.tsx`, settings card test:

37. Groups render in the fixed order with headers; empty groups absent.
38. No request under 3 characters; debounce; stale responses ignored.
39. Arrow keys skip headers; `aria-activedescendant` follows; Enter picks;
    Escape closes.
40. EV row shows city and the lock line, not the address; picking calls
    resolve and fills the address.
41. Rate-limited and remote-error states keep own partners usable.
42. Toast for `created`/`updated`, none for `unchanged`/`skipped`.
43. Settings switch: default per kind, explicit toggle persists, disabled
    without adószám.
44. hu/en key parity.

## 10. Build split

**PR 1 — Auto-save.** `client.dedupe_key` + index, `lib/clients/dedupe.ts`,
`lib/clients/auto-save.ts`, hook in `upsertInvoice`, `partnerAutoSave` on the
session routes, toast + inline note + "will save" line, backfill script,
`partnerAutoSave.*` keys, tests 1–15, 42. Not gated.

**PR 2 — Unified field, no cross-account data.** `/api/partners/search` and
`/api/partners/resolve` with the directory and NAV groups,
`company_directory.incorporation`, `partner_search_audit`, rate limit,
`pickToken`, grouped `PartnerPicker`, `usePartnerSearch`, all states,
`partnerSearch.*` keys, removal of `/api/company/search`, tests 22–25, 27,
30–41, 44. Run `security-reviewer` on it.

**PR 3 — Partner network.** `company.partner_search_visibility`, effective
visibility, settings card, network source, tests 16–21, 26, 28–29, 43. This PR
exposes one account's data to another, so it is opened as a pull request for
**owner sign-off (privacy/legal)** and is not auto-merged by Ship.

All schema changes are additive (nullable columns, new table, new indexes).
Implementers edit `db/schema.ts` and run `drizzle-kit generate` only; check
the next migration number against open branches before generating.

## 11. Open questions for the owner

1. Existing company accounts become searchable by default the moment PR 3
   ships. Do they get a one-time in-app notice first, and does the privacy
   policy need an update before that?
2. Is `taxMode` a reliable EV/company signal? The spec treats `tao`/`kiva` as
   company and everything else, including unset, as EV (hidden by default).
   An explicit "vállalkozási forma" field would be cleaner.
3. Helyesbítő that corrects the buyer's name or address: should it update the
   saved partner? The spec says no.
4. An EV's full address is revealed to any signed-in user who picks the row
   (20 picks per 10 minutes, audited). Is that limit acceptable?
5. Audit retention of 90 days and storing the normalized query text: confirm.
6. Should the v1 API also get a partner search endpoint? Not in this spec.
