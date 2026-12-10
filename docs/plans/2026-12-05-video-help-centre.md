# Súgó / Videótár — searchable video help centre

Date: 2026-12-05 · Backlog item: `docs/loop-queue.md` → "Searchable video help centre" ·
Status: spec + canvas boards, no app code yet.

Owner request (verbatim): "kell egy kereshető, jól dokumentált videó adatbázis arról, hogy a
legfontosabb funkciókat hogy kell használni az appban, a bővítménybeállítástól kezdve,
számlakiállítás, nyugtakiállítás, először a legfontosabb 15 funkcióról tervezz videót és jól
kereshető legyen szövegekkel meg jól strukturáltan baloldali tartalomjegyzékkel jobb oldalt
nagyban videóval nézzen ki a felület és ez legyen előkészítve".

"Előkészítve" is read as: the whole centre ships now with **text guides and placeholder
posters**; real recordings drop in later by filling one field (`videoUrl`) per video.

---

## 0. Shipped-status check (done against `main` @ `f1c3d60`)

The help centre may only present features that are live. Status was checked in code, not
from memory:

| Feature | Evidence on `main` | Status |
|---|---|---|
| Invoice, díjbekérő, előlegszámla | `components/invoices/DocumentTypeTabs.tsx` (invoice / proforma / advance), `app/(app)/invoices/new.tsx` | live |
| Díjbekérő → számla | `lib/invoices/convert-proforma.ts`, `invoices.convert.action` | live |
| Sztornó | `lib/invoices/storno-handler.ts`, `app/api/invoices/[id]/storno+api.ts` | live |
| Helyesbítő | `lib/invoices/modify-handler.ts`, `app/api/invoices/[id]/modify` | live |
| Nyugta | `app/(app)/receipts/{index,new,[id]}` | live |
| NAV Online Számla (demó + teszt) | `app/(app)/settings/nav.tsx`; `productionEnabled` is a server flag | live (demo/test only in videos) |
| Partners, products | `app/(app)/clients`, `app/(app)/products` | live |
| Foreign currency + exchange rate | `lib/currency`, `lib/exchange-rates`, `invoices.*.exchangeRate` | live |
| E-mail sending, template editor | `lib/email`, `app/(app)/email-editor` | live |
| Payment reminders | `app/(app)/settings/reminders.tsx`, `lib/reminders` | live |
| Bulk upload, data export | `app/(app)/bulk`, `app/(app)/export` | live |
| Team roles | `app/(app)/settings/access.tsx` (owner / admin / accountant / viewer) | live |
| API keys | `app/(app)/settings/api-keys.tsx` | live |
| Dashboard, invoice list | `app/(app)/dashboard`, `app/(app)/invoices/index.tsx` | live |
| **Barion payment link** | `lib/payments/availability.ts`: `REAL_PROVIDER_IMPLEMENTATIONS` is an **empty set**; `barion.ts` is a stub adapter; the UI hides it and the API returns `paymentProviderUnavailable` | **coming_soon** |
| Bank statement import | only `lib/bank-matching/*` (pure scoring); no route, no screen | coming_soon |
| AI assistant | no code on `main` | coming_soon |
| Webshop / WooCommerce plugin | no code on `main` | coming_soon |
| Spreadsheet invoice import (`/import`) | behind `EXPO_PUBLIC_ENABLE_INVOICE_IMPORT`, off by default | not covered (no video) |

**Correction to the brief:** the brief listed the Barion link as live. It is not — the
adapter is a stub and is gated off. It gets a script but is `coming_soon` and hidden.

The owner's "bővítménybeállítás" (webshop plugin setup) is therefore **not** among the 15
visible videos. Its script is prepared (video 19) and appears the day the plugin ships and
its `status` flips to `live`.

---

## 1. Information architecture

### 1.1 Topic groups (left table of contents)

TOC order is by topic, not by importance. Importance (`order`) decides recording priority
and tie-breaks in search.

| # | Topic id | Label (hu) | Label (en) | Videos (TOC order) |
|---|---|---|---|---|
| 1 | `getting-started` | Első lépések | Getting started | Cégadatok és fiók beállítása · NAV Online Számla bekötése · Partnerek és termékek · *(AI asszisztens — coming_soon)* |
| 2 | `issuing` | Bizonylatok kiállítása | Issuing documents | Számla kiállítása · Nyugta kiállítása · Díjbekérő · Előlegszámla · Devizás számla |
| 3 | `corrections` | Javítás és érvénytelenítés | Corrections | Sztornó számla · Helyesbítő számla |
| 4 | `sending` | Küldés és áttekintés | Sending and overview | E-mail küldés és emlékeztetők · Főoldal és számlalista · *(Barion fizetési link — coming_soon)* · *(Banki kivonat — coming_soon)* |
| 5 | `data-team` | Adatok és csapat | Data and team | Tömeges feltöltés és adatexport · Csapattagok és szerepkörök · API-kulcsok · *(Webshop-bővítmény — coming_soon)* |

A group with zero visible videos is not rendered.

### 1.2 Routes

All inside the signed-in AppShell (`app/(app)/`), so `requireSession`-style auth gating of
the layout applies and the sidebar stays visible.

| Route | File | Behaviour |
|---|---|---|
| `/help` | `app/(app)/help/index.tsx` | Desktop (≥768): renders the same two-pane screen with the first video by `order` selected (Számla kiállítása). Mobile: renders the TOC list + search as the landing page. |
| `/help/[slug]` | `app/(app)/help/[slug].tsx` | One video. Unknown slug or a `coming_soon` slug → the help "not found" state (never a 500, never leaks hidden titles). |
| `/help?q=szamla` | same as `/help` | Search results replace the right pane (desktop) / the list (mobile). `q` is the only search state; it lives in the URL so results are shareable and Back works. |
| `/help/[slug]?t=95` | — | Deep link to second 95. With a real video: seek and focus the player. In placeholder phase: scroll to and highlight the transcript cue / chapter at that time. |
| `/help/[slug]?t=95&q=árfolyam` | — | Same, and matches of `q` stay highlighted in the transcript. |

Route helpers to add in `lib/navigation.ts`: `help`, `helpVideo(slug, opts?: { t?: number; q?: string })`,
`helpSearch(q)`.

`t` and `q` are not personal data (a search term in a help centre and a number), so they
are fine as query parameters.

**Public version.** Worth doing, but **not in PR 1**. A public `/sugo/[slug]` (Hungarian
path, next to `/blog`) would let prospects and Google see real how-to content. It is
marketing-adjacent, so: only `live` videos, the `claims-check` skill must pass, and the
tax/legal wording of the scripts needs the same owner sign-off as marketing copy. The
content file is plain data, so a public route can reuse it unchanged. Open question Q5.

### 1.3 Entry points

| Where | What | PR |
|---|---|---|
| Desktop sidebar | New item **Súgó** (lucide `CircleHelp`) in `SIDEBAR_SECONDARY_NAV`, first in the list. | 1 |
| Mobile "Továbbiak" sheet | **Súgó** row in `MOBILE_MORE_NAV`, directly above Beállítások. | 1 |
| Contextual "?" | A 44×44 icon button `HelpLink` (`aria-label="Súgó: {video title}"`) in the `PageHeader` actions of complex screens, deep-linking to the matching slug. First set: `/invoices/new` → `szamla-kiallitasa`, `/receipts/new` → `nyugta-kiallitasa`, `/settings/nav` → `nav-online-szamla-bekotese`, `/bulk` → `tomeges-feltoltes-es-export`, `/settings/access` → `csapattagok-es-szerepkorok`, `/settings/api-keys` → `api-kulcsok`, `/settings/reminders` → `email-kuldes-es-emlekeztetok`. The mapping is derived from each video's `appRoute` (see `findHelpForRoute`), not hand-wired per screen. | 1 (component + the 7 screens) |
| Empty states | A secondary text link under the primary CTA: "Nézd meg, hogyan működik (≈N perc)". First set: invoices, receipts, clients, products empty states. | 2 |
| Invoice detail overflow | For sztornó / helyesbítő confirm dialogs: a "Mi ez?" link to the matching video. | 2 |
| Assistant | When the assistant ships, its answers cite help videos through `searchHelp(query)` from the same content file. Nothing to build now beyond keeping the search function UI-free. | later |
| Global search (top strip) | A fourth result group "Súgó". | 2 |

---

## 2. Content model

One static, typed content module — the same approach as `lib/blog/` (no CMS, no database).
Lives in `lib/help/`.

```ts
// lib/help/types.ts

export type HelpLocale = "hu" | "en";

/** Text that exists in Hungarian and, once translated, in English. */
export type Localized = { hu: string; en?: string };

export type HelpTopicId =
  | "getting-started"
  | "issuing"
  | "corrections"
  | "sending"
  | "data-team";

export type HelpTopic = {
  id: HelpTopicId;
  title: Localized;
  /** Position in the left table of contents. */
  order: number;
};

/**
 * "live": the feature is shipped on main and passed its gate — the video is listed,
 * searchable and linkable.
 * "coming_soon": a script exists but the feature is not live. The entry is filtered out of
 * the TOC, the search index, related-video lists, HelpLink and the route (404 state).
 * Nothing about it reaches the client UI.
 */
export type HelpFeatureStatus = "live" | "coming_soon";

export type HelpChapter = {
  /** Stable within the video; used for React keys and anchors. */
  id: string;
  title: Localized;
  /** Start, whole seconds from the beginning of the video. */
  startSeconds: number;
};

/** One transcript line. Doubles as a caption cue once a video exists. */
export type HelpTranscriptCue = {
  startSeconds: number;
  text: Localized;
};

export type HelpStep = {
  /** 1-based; rendered as the visible number. */
  n: number;
  text: Localized;
  /** Optional: jump the player to where this step is shown. */
  atSeconds?: number;
};

export type HelpVideoHost = "youtube" | "mux" | "vimeo" | "file";

export type HelpVideo = {
  /** Stable id, never reused: "hv-01" … */
  id: string;
  /** URL segment, lowercase ASCII, hyphenated: "szamla-kiallitasa". */
  slug: string;
  /** Importance rank, 1 = most important. Recording order and search tie-break. */
  order: number;
  topic: HelpTopicId;
  /** Position inside its topic in the TOC. */
  topicOrder: number;

  title: Localized;
  /** One line: what the viewer can do after watching. */
  goal: Localized;
  audience: Localized;
  prerequisites: Localized[];

  /** Planned length while there is no recording; real length afterwards. */
  durationSeconds: number;
  chapters: HelpChapter[];
  transcript: HelpTranscriptCue[];
  steps: HelpStep[];

  /** Slugs. Entries pointing at non-live videos are dropped at read time. */
  related: string[];
  /** Extra search terms: synonyms, misspellings, English terms, old names. hu and en mixed. */
  keywords: string[];

  /** null = placeholder phase: poster + "Hamarosan" + the full text guide. */
  videoUrl: string | null;
  videoHost?: HelpVideoHost;
  /** Static poster; null → the generated navy poster with the title. */
  posterUrl: string | null;

  /** The app screen the video is about. Drives "Megnyitás az appban" and HelpLink. */
  appRoute: string;
  status: HelpFeatureStatus;
  /** ISO date the script was last checked against the shipped UI. */
  reviewedAt: string;
};
```

```ts
// lib/help/index.ts — the only API screens and other modules use

export function listHelpTopics(): HelpTopic[];                    // topics with ≥1 live video
export function listHelpVideos(): HelpVideo[];                    // live only, by `order`
export function listHelpVideosByTopic(): { topic: HelpTopic; videos: HelpVideo[] }[];
export function getHelpVideo(slug: string): HelpVideo | null;     // null for unknown AND coming_soon
export function getRelatedHelpVideos(video: HelpVideo): HelpVideo[];
export function findHelpForRoute(pathname: string): HelpVideo | null; // exact appRoute match, live only
export function pickText(text: Localized, locale: HelpLocale): string; // en falls back to hu
export function formatTimestamp(seconds: number): string;         // 95 → "1:35"
export function chapterAt(video: HelpVideo, seconds: number): HelpChapter | null;
export function toWebVtt(cues: HelpTranscriptCue[], locale: HelpLocale, endSeconds: number): string;
```

Rules the content file must satisfy (enforced by `lib/help/videos.test.ts`):
unique `id`, `slug`, `order`; slugs are `[a-z0-9-]+`; every `topic` exists; chapters start at
0 and are strictly increasing and `< durationSeconds`; transcript cues are non-decreasing;
steps are numbered 1..n without gaps; every `related` slug exists; `appRoute` is one of the
values in `lib/navigation.ts`; every `live` video has ≥3 chapters, ≥4 steps, a non-empty
Hungarian transcript and ≥5 keywords; `coming_soon` videos never appear in any `list*` /
`get*` / `find*` / search result.

Other UI languages (ar/fa/es/ru) fall back to English and then Hungarian; chrome strings go
through i18n as usual. Transcripts are translated to English in PR 1 only for titles,
goals, chapters and steps; full English transcripts are PR 2 (see Q3).

---

## 3. The 15 videos (ordered by importance) + 4 prepared for later

Conventions for every script:

- **Narration is procedural ("így csináld"), never advice ("ekkor ezt kell tenned az
  adótörvény szerint").** Videos 3, 4, 7, 8, 9, 10 and 11 (NAV, nyugta, sztornó, helyesbítő, díjbekérő, előleg, devizás)
  touch tax/legal territory: their wording needs owner sign-off before recording
  (CLAUDE.md: tax and legal items need explicit human sign-off). Each such video carries the
  on-screen line "Ez használati útmutató, nem adótanácsadás."
- Recording account: a seeded demo company in **demó or teszt NAV mode**. Never production.
  No real partner data on screen.
- Quoted UI labels below were read from `lib/i18n/locales/hu.ts` on 2026-12-05. Before
  recording, re-check every label against the shipped screen and bump `reviewedAt`.
- Timestamps are planning values; after recording they are replaced by measured ones.
- Target length 2–4 minutes. One task per video.

### Overview

| # | Slug | Title (hu) | Topic | Length | Status |
|---|---|---|---|---|---|
| 1 | `szamla-kiallitasa` | Számla kiállítása | issuing | 4:10 | live |
| 2 | `cegadatok-es-fiok-beallitasa` | Cégadatok és fiók beállítása | getting-started | 3:00 | live |
| 3 | `nav-online-szamla-bekotese` | NAV Online Számla bekötése (demó és teszt mód) | getting-started | 3:30 | live |
| 4 | `nyugta-kiallitasa` | Nyugta kiállítása | issuing | 2:30 | live |
| 5 | `partnerek-es-termekek` | Partnerek és termékek kezelése | getting-started | 3:20 | live |
| 6 | `email-kuldes-es-emlekeztetok` | Számla küldése e-mailben és fizetési emlékeztetők | sending | 3:40 | live |
| 7 | `sztorno-szamla` | Sztornó számla készítése | corrections | 2:20 | live |
| 8 | `helyesbito-szamla` | Helyesbítő számla készítése | corrections | 2:50 | live |
| 9 | `dijbekero` | Díjbekérő kiállítása és számlává alakítása | issuing | 3:00 | live |
| 10 | `elolegszamla` | Előlegszámla kiállítása | issuing | 2:40 | live |
| 11 | `devizas-szamla` | Devizás számla és árfolyam | issuing | 3:00 | live |
| 12 | `fooldal-es-szamlalista` | Főoldal és számlalista: keresés, szűrés, fizetettnek jelölés | sending | 3:10 | live |
| 13 | `tomeges-feltoltes-es-export` | Tömeges feltöltés és adatexport | data-team | 3:30 | live |
| 14 | `csapattagok-es-szerepkorok` | Csapattagok és szerepkörök | data-team | 2:40 | live |
| 15 | `api-kulcsok` | API-kulcsok létrehozása | data-team | 2:20 | live |
| 16 | `barion-fizetesi-link` | Fizetési link Barionnal | sending | 2:30 | coming_soon |
| 17 | `banki-kivonat-importalasa` | Banki kivonat importálása és befizetések párosítása | sending | 3:30 | coming_soon |
| 18 | `ai-asszisztens` | Az AI asszisztens használata | getting-started | 2:30 | coming_soon |
| 19 | `webshop-bovitmeny-beallitasa` | Webshop-bővítmény (WooCommerce) beállítása | data-team | 4:00 | coming_soon |

---

### 1. Számla kiállítása — `szamla-kiallitasa`

- **Goal:** Az első számlád kiállítása partnerrel, tétellel, előnézettel.
- **Audience:** Új felhasználó, aki most állít ki először számlát az InvoHubban.
- **Prerequisites:** Kitöltött cégadatok (2. videó). Partner nem kell előre — menet közben is felvehető.
- **App route:** `/invoices/new` · **Keywords:** számla, szamla, számlázás, új számla, kiállítás, kiallitas, invoice, issue invoice, tétel, áfa, afa, AAM, fizetési határidő, piszkozat, draft, véglegesítés, PDF

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Partner kiválasztása | 0:20 |
| Tételek és áfa | 1:05 |
| Dátumok és fizetési mód | 2:10 |
| Előnézet és kiállítás | 2:50 |
| Mi történik kiállítás után? | 3:35 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Főoldal; kurzor az „Új" gombon. | „Ebben a videóban kiállítjuk az első számládat. Nagyjából három perc, és a végén kész PDF-ed lesz." |
| 0:20 | Kattintás: Új → Új számla. A szerkesztő megnyílik, felül a bizonylattípus: Számla. „Kinek szól a bizonylat?" mezőbe gépelés. | „Kattints az Új gombra, majd az Új számlára. Először azt add meg, kinek szól a számla. Kezdd el írni a partner nevét vagy adószámát — ha már szerepel a partnereid között, válaszd ki a listából." |
| 0:45 | Új partner adatai kitöltve: név, adószám, cím, e-mail. | „Ha új partnerről van szó, töltsd ki itt az adatait. Az e-mail-cím nem kötelező, de ha megadod, a számlát egy kattintással el is tudod küldeni." |
| 1:05 | Tételsor: megnevezés, mennyiség, egység, nettó egységár, áfakulcs. | „Jöhetnek a tételek. Írd be a megnevezést, a mennyiséget és a nettó egységárat, majd válaszd ki az áfakulcsot. A sor végén azonnal látod a bruttó összeget." |
| 1:40 | Második tétel hozzáadása mentett termékből. | „Új sort a tétel hozzáadásával veszel fel. Ha a termékeid között már szerepel, elég a nevét elkezdeni írni." |
| 2:10 | „Dátumok és fizetés" szakasz: kelte, teljesítés, határidő, fizetési mód. | „A Dátumok és fizetés résznél állítsd be a teljesítés dátumát, a fizetési határidőt és a fizetési módot. A számla keltét a rendszer adja." |
| 2:50 | Előnézet a jobb oldalon; görgetés a PDF-en. | „Mielőtt kiállítod, nézd át az előnézetet. Itt pontosan azt látod, amit a partnered kapni fog." |
| 3:10 | Kattintás: „Kiállítás". Megerősítés, sorszám megjelenik. | „Ha minden rendben, kattints a Kiállítás gombra. A számla ekkor kap sorszámot — innentől már nem szerkeszthető, csak sztornózható vagy helyesbíthető." |
| 3:35 | Számla adatlapja: PDF letöltés, e-mail küldés, NAV állapot. | „A kiállított számla adatlapján letöltheted a PDF-et, elküldheted e-mailben, és látod a NAV-beküldés állapotát is. Ha még nem állnál készen, a számlát piszkozatként is elmentheted, és később folytathatod." |

**Steps:** 1. Kattints az **Új** gombra, majd az **Új számla** lehetőségre. 2. Válaszd ki a partnert, vagy add meg egy új partner adatait. 3. Vedd fel a tételeket: megnevezés, mennyiség, nettó egységár, áfakulcs. 4. Állítsd be a teljesítés dátumát, a fizetési határidőt és a fizetési módot. 5. Ellenőrizd az előnézetet. 6. Kattints a **Kiállítás** gombra. 7. Töltsd le a PDF-et, vagy küldd el e-mailben.

**Related:** `partnerek-es-termekek`, `email-kuldes-es-emlekeztetok`, `sztorno-szamla`, `devizas-szamla`

---

### 2. Cégadatok és fiók beállítása — `cegadatok-es-fiok-beallitasa`

- **Goal:** A vállalkozásod adatai egyszer jól megadva, hogy minden számlán helyesen szerepeljenek.
- **Audience:** Frissen regisztrált egyéni vállalkozó.
- **Prerequisites:** InvoHub-fiók; kéznél az adószám, a székhely címe és a bankszámlaszám.
- **App route:** `/settings/company` · **Keywords:** cégadatok, cegadatok, adószám, adoszam, székhely, bankszámlaszám, IBAN, beállítás, regisztráció, onboarding, első lépések, company settings, logó, nyelv, téma

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Cég adatai az első belépéskor | 0:15 |
| Beállítások › Cégadatok | 1:10 |
| Bankszámla és számlázási alapértékek | 1:50 |
| Nyelv és megjelenés | 2:30 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Bejelentkezés utáni „Cég adatai" képernyő. | „Mielőtt számlázni kezdesz, add meg a vállalkozásod adatait. Ezt egyszer kell megtenni, és utána minden bizonylatra automatikusan rákerülnek." |
| 0:15 | Cégnév, adószám (12345678-1-12 formátum), székhely kitöltése. | „Írd be a vállalkozásod nevét, az adószámodat és a székhelyed címét. Az adószámot nyolc számjegy, áfakód, megyekód formában várjuk — ha elírod, a mező jelzi." |
| 1:10 | Beállítások → Cégadatok. | „Ezeket az adatokat később a Beállítások, Cégadatok oldalon bármikor módosíthatod." |
| 1:50 | Bankszámlaszám mező; alapértelmezett fizetési határidő és pénznem. | „Add meg a bankszámlaszámodat, hogy az átutalásos számlákon szerepeljen. Itt állíthatod be az alapértelmezett fizetési határidőt és pénznemet is, így ezeket nem kell minden számlánál újra megadnod." |
| 2:30 | Beállítások → Nyelv és megjelenés: nyelvválasztó, világos/sötét téma. | „Végül a Nyelv és megjelenés oldalon választhatsz nyelvet és témát. A kezelőfelület nyelve független a számla nyelvétől — azt számlánként állítod be." |

**Steps:** 1. Az első belépéskor töltsd ki a **Cég adatai** űrlapot: cégnév, adószám, székhely. 2. Nyisd meg a **Beállítások › Cégadatok** oldalt. 3. Add meg a bankszámlaszámodat. 4. Állítsd be az alapértelmezett fizetési határidőt és pénznemet. 5. A **Nyelv és megjelenés** oldalon válassz nyelvet és témát. 6. Mentsd a módosításokat.

**Related:** `nav-online-szamla-bekotese`, `szamla-kiallitasa`, `csapattagok-es-szerepkorok`

---

### 3. NAV Online Számla bekötése (demó és teszt mód) — `nav-online-szamla-bekotese`

- **Goal:** A NAV-kapcsolat kipróbálása demó módban, majd a NAV tesztkörnyezetével — valódi adatszolgáltatás nélkül.
- **Audience:** Vállalkozó, aki szeretné kipróbálni, hogyan működik a NAV-beküldés az InvoHubban.
- **Prerequisites:** Kitöltött cégadatok. Teszt módhoz: a közös InvoHub NAV tesztfiók (ha a szerveren be van állítva) vagy saját NAV technikai felhasználó a NAV **teszt** felületéről.
- **App route:** `/settings/nav` · **Keywords:** NAV, nav, Online Számla, online szamla, OSA, technikai felhasználó, technikai felhasznalo, aláíró kulcs, cserekulcs, XML, beküldés, bekuldes, adatszolgáltatás, demó, teszt, kapcsolat tesztelése
- **Sign-off — ellenőrizendő (human sign-off):** every NAV sentence in this script is compliance wording and needs owner approval before recording and before PR 1 merges.
- **What the code does today (`lib/nav/environment.ts`, `lib/nav/auto-submit.ts`):** `demo` never calls the network (in-process simulator). `test` sends to the NAV Online Számla **test** endpoint (`api-test.onlineszamla.nav.gov.hu`) — that is not real reporting and has no legal effect. `production` is hard-disabled unless the server sets `NAV_PRODUCTION_ENABLED=true`; without it a stored "production" mode silently falls back to demo, and even with it live submission requires the company's **own** technical user (the shared test account never reports live). The video must not show, promise or imply live reporting, and must say plainly that demó/teszt does not fulfil the NAV reporting obligation. Before recording, confirm the switch's actual value on the deployed server.

| Chapter | Start |
|---|---|
| Bevezető: mi a demó és mi a teszt mód? | 0:00 |
| Demó mód kipróbálása | 0:30 |
| Átállás teszt módra | 1:15 |
| Kapcsolat tesztelése | 2:10 |
| Tesztbeküldés és állapot egy számlán | 2:40 |
| Mi nem valódi adatszolgáltatás? | 3:05 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Beállítások → NAV; „NAV kapcsolat" kártya, demó jelvény. | „Ebben a videóban a NAV Online Számla kapcsolat két kipróbálható módját mutatjuk meg. Demó módban semmi nem megy ki a NAV felé. Teszt módban a számla a NAV tesztrendszerébe kerül. Fontos: egyik sem valódi adatszolgáltatás, egyiknek sincs joghatása — demó és teszt módban a NAV felé semmi nem kerül bejelentésre." *(ellenőrizendő)* |
| 0:30 | Jelvény: „Demó mód — semmi nem kerül beküldésre a NAV felé". „Kapcsolat tesztelése" → zöld üzenet. | „Új fióknál a demó mód az alapértelmezett. Itt egy beépített szimulátor válaszol a NAV helyett, így nyugodtan kísérletezhetsz — NAV-fiókra sincs szükség. A demó módban kiállított számlát a NAV nem kapja meg." *(ellenőrizendő)* |
| 1:15 | Módváltó: Teszt. Két lehetőség: „InvoHub közös NAV teszt fiók" / „Saját NAV technikai felhasználó". | „Ha a NAV tesztkörnyezetével is kipróbálnád, válts teszt módra. Ez a NAV külön tesztrendszere: az ide küldött adat nem számít adatszolgáltatásnak. Ha elérhető a közös InvoHub tesztfiók, nincs mit kitöltened. Ha a sajátodat használnád, add meg a NAV teszt felületén létrehozott technikai felhasználó adatait." |
| 1:45 | Technikai felhasználó mezők kitöltése (kitakart értékekkel), Mentés. | „A technikai felhasználó nevét, jelszavát, az aláíró kulcsot és a cserekulcsot a NAV felületéről másolhatod ki. Ezeket titkosítva tároljuk." |
| 2:10 | „Kapcsolat tesztelése" → „Sikeres kapcsolat a NAV teszt környezettel." | „Mentés után kattints a Kapcsolat tesztelése gombra. Ha zöld visszajelzést kapsz, a kapcsolat működik." |
| 2:40 | Egy kiállított számla adatlapja, NAV szakasz: „Beküldés a NAV-nak", majd állapot. | „Innentől a kiállított számlák adatlapján látod a tesztbeküldés állapotát, és szükség esetén újra is próbálhatod. A díjbekérő nem számla, azt nem küldjük be." |
| 3:05 | Felirat: „Demó és teszt mód: nincs valódi NAV-adatszolgáltatás." Az éles mód nem kerül bemutatásra. | „Még egyszer: demó és teszt módban az InvoHub nem teljesíti helyetted a NAV-adatszolgáltatást. Az éles beküldés csak akkor érhető el, ha az üzemeltető a szerveren engedélyezte, és megadtad a saját éles NAV technikai felhasználódat — ebben a videóban ezt nem mutatjuk be." *(ellenőrizendő)* |

**Steps:** 1. Nyisd meg a **Beállítások › NAV** oldalt. 2. Demó módban kattints a **Kapcsolat tesztelése** gombra, és próbálj ki egy beküldést. 3. Válts **teszt** módra. 4. Válaszd a közös InvoHub tesztfiókot, vagy add meg a saját NAV technikai felhasználód adatait. 5. Mentsd, majd kattints a **Kapcsolat tesztelése** gombra. 6. Egy kiállított számla adatlapján ellenőrizd a tesztbeküldés állapotát. 7. Ne feledd: demó és teszt módban semmi nem kerül bejelentésre a NAV felé, és egyiknek sincs joghatása *(ellenőrizendő)*.

**Related:** `cegadatok-es-fiok-beallitasa`, `szamla-kiallitasa`, `sztorno-szamla`

---

### 4. Nyugta kiállítása — `nyugta-kiallitasa`

- **Goal:** Nyugta kiállítása néhány másodperc alatt, QR-kódos ellenőrző linkkel.
- **Audience:** Vállalkozó, aki magánszemélyeknek ad el, és nem kérnek tőle számlát.
- **Prerequisites:** Kitöltött cégadatok.
- **App route:** `/receipts/new` · **Keywords:** nyugta, nyugtakiállítás, nyugtakiallitas, e-nyugta, blokk, receipt, QR-kód, qr kod, készpénz, kártya, magánszemély
- **Sign-off — ellenőrizendő:** tax wording needs owner approval. The script makes **no** promise about the numbering and **no** claim that a software-issued nyugta replaces an online pénztárgép or satisfies the nyugtaadási kötelezettség; whether it does for a given activity is a tax question (Áfa tv. 165–166. §, ellenőrizendő) and stays out of the narration. The video shows the on-screen line „Ez használati útmutató, nem adótanácsadás."

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Új nyugta indítása | 0:15 |
| Tétel, összeg, fizetési mód | 0:40 |
| Kiállítás és QR-kód | 1:30 |
| Nyugták listája | 2:05 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Nyugták lista (üres állapot vagy néhány sor). | „Ha a vevőd nem kér számlát, nyugtát adhatsz neki. Megmutatjuk, hogyan." |
| 0:15 | Új → Új nyugta. | „Kattints az Új gombra, majd az Új nyugtára. Telefonon ugyanezt az alsó sáv Új gombjával éred el." |
| 0:40 | Tétel megnevezés + összeg; ügyfél neve üresen („Opcionális"); fizetési mód; pénznem; nyelv. | „Írd be, mit adtál el, és mennyiért. Az ügyfél neve nem kötelező. Válaszd ki a fizetési módot, és ha kell, a nyugta nyelvét és pénznemét." |
| 1:30 | „Nyugta kiállítása" → kész nyugta QR-kóddal, „Link másolása". | „Kattints a Nyugta kiállítása gombra. A nyugta a sorszámát kiállításkor, automatikusan kapja meg. A kész nyugtán QR-kódot találsz: a vevőd ezt beolvasva meg tudja nyitni és ellenőrizni a nyugtát. A linket ki is másolhatod." |
| 2:05 | Nyugták lista, egy sor megnyitása; „Új nyugta". | „A kiállított nyugtákat a Nyugták menüben találod. Ha sorban több vevőt szolgálsz ki, az Új nyugta gombbal rögtön kezdheted a következőt." |

**Steps:** 1. Kattints az **Új** gombra, majd az **Új nyugta** lehetőségre. 2. Add meg a tételt és az összeget. 3. Válaszd ki a fizetési módot (és szükség esetén a nyelvet, pénznemet). 4. Kattints a **Nyugta kiállítása** gombra. 5. Mutasd meg a QR-kódot a vevőnek, vagy másold ki a linket. 6. A korábbi nyugtákat a **Nyugták** menüben találod.

**Related:** `szamla-kiallitasa`, `partnerek-es-termekek`, `tomeges-feltoltes-es-export`

---

### 5. Partnerek és termékek kezelése — `partnerek-es-termekek`

- **Goal:** Visszatérő vevők és gyakori tételek elmentése, hogy a számlázás pár kattintás legyen.
- **Audience:** Aki már kiállított egy-két számlát, és gyorsítana.
- **Prerequisites:** Nincs.
- **App route:** `/clients` · **Keywords:** partner, partnerek, ügyfél, ugyfel, vevő, vevo, client, customer, termék, termek, szolgáltatás, product, cikk, egységár, adószám keresés, törzsadat

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Új partner felvétele | 0:15 |
| Partner szerkesztése és számlái | 1:05 |
| Termék vagy szolgáltatás mentése | 1:45 |
| Mentett adatok használata számlán | 2:40 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Partnerek lista. | „A visszatérő vevőidet és a gyakran számlázott tételeidet érdemes elmenteni. Így legközelebb elég a nevüket elkezdeni írni." |
| 0:15 | Partnerek → Új partner; név, adószám, cím, e-mail. | „A Partnerek menüben kattints az Új partner gombra. Add meg a nevét, a címét, cég esetén az adószámát, és ha van, az e-mail-címét." |
| 1:05 | Partner sor menüje: szerkesztés, „Számlái", „Számla ennek a partnernek". | „Egy partner sorából megnyithatod az adatait, megnézheted az eddigi számláit, vagy rögtön új számlát indíthatsz neki." |
| 1:45 | Termékek → új termék: megnevezés, egység, nettó ár, áfakulcs. | „A Termékek menüben ugyanígy mentheted el a szolgáltatásaidat és termékeidet: megnevezés, mennyiségi egység, nettó ár és áfakulcs." |
| 2:40 | Számlaszerkesztő: partner és tétel kiválasztása listából. | „Számlakiállításkor a mentett partner és a mentett tétel is megjelenik a javaslatok között — az adatokat nem kell újra begépelned." |

**Steps:** 1. Nyisd meg a **Partnerek** menüt, és kattints az **Új partner** gombra. 2. Töltsd ki a partner adatait, majd mentsd. 3. A partner sorából nyisd meg a számláit, vagy indíts neki új számlát. 4. Nyisd meg a **Termékek** menüt, és vegyél fel egy terméket vagy szolgáltatást. 5. Számlakiállításkor válaszd ki a mentett partnert és tételt a javaslatokból.

**Related:** `szamla-kiallitasa`, `tomeges-feltoltes-es-export`, `nyugta-kiallitasa`

---

### 6. Számla küldése e-mailben és fizetési emlékeztetők — `email-kuldes-es-emlekeztetok`

- **Goal:** A számla eljut a partnerhez PDF-ként, a lejárt számlákra pedig magától megy emlékeztető.
- **Audience:** Aki eddig kézzel csatolta a PDF-et, és kergette a fizetést.
- **Prerequisites:** Legalább egy kiállított számla; a partnernél megadott e-mail-cím.
- **App route:** `/settings/reminders` · **Keywords:** e-mail, email, küldés, kuldes, számla küldése, levél, sablon, e-mail szerkesztő, emlékeztető, emlekezteto, fizetési felszólítás, lejárt, késedelmes, reminder, overdue

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Küldés kiállításkor | 0:15 |
| Küldés utólag az adatlapról | 0:55 |
| Az e-mail szövegének testreszabása | 1:30 |
| Automatikus fizetési emlékeztetők | 2:20 |
| Emlékeztető egyetlen számlára | 3:10 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Számla adatlap, e-mail gomb. | „A számlát nem kell letöltened és külön levélhez csatolnod. Az InvoHub elküldi helyetted, és a késve fizetőknek is tud szólni." |
| 0:15 | Szerkesztő: „Bizonylat elküldése e-mailben" jelölő; „Kiállítás és küldés". | „Kiállításkor jelöld be, hogy a bizonylat menjen ki e-mailben, vagy válaszd a Kiállítás és küldés lehetőséget. Ehhez a partnernél legyen megadva e-mail-cím." |
| 0:55 | Adatlap → „E-mail küldése" → visszajelzés: „A számla e-mailben elküldve PDF melléklettel." | „Már kiállított számlát az adatlapjáról küldhetsz el. A partnered a PDF-et mellékletként kapja meg." |
| 1:30 | E-mail szerkesztő menü: sablon szövege, előnézet. | „Az E-mail szerkesztőben átírhatod a levél szövegét, és azonnal látod az előnézetet." |
| 2:20 | Beállítások → Fizetési emlékeztetők: gyakoriság (nap), maximum darab, „Ütemezés mentése". | „A Beállítások, Fizetési emlékeztetők oldalon megadhatod, hány naponta menjen emlékeztető a lejárt számlákra, és legfeljebb hány darab számlánként. Mentsd az ütemezést — innentől automatikusan megy." |
| 3:10 | Lejárt számla adatlapja → „E-mail emlékeztető". | „Ha csak egy konkrét számlára küldenél emlékeztetőt, azt a számla adatlapjáról is megteheted." |

**Steps:** 1. Kiállításkor jelöld be a **Bizonylat elküldése e-mailben** lehetőséget, vagy válaszd a **Kiállítás és küldés** gombot. 2. Kiállított számlánál az adatlapon kattints az **E-mail küldése** gombra. 3. Az **E-mail szerkesztő** menüben igazítsd a levél szövegét. 4. Nyisd meg a **Beállítások › Fizetési emlékeztetők** oldalt. 5. Add meg a gyakoriságot és a maximális darabszámot, majd kattints az **Ütemezés mentése** gombra. 6. Egyedi emlékeztetőt a számla adatlapjáról küldhetsz.

**Related:** `szamla-kiallitasa`, `fooldal-es-szamlalista`, `partnerek-es-termekek`

---

### 7. Sztornó számla készítése — `sztorno-szamla`

- **Goal:** Egy hibásan kiállított számla érvénytelenítése sztornó számlával.
- **Audience:** Aki rossz partnernek, rossz összeggel vagy tévedésből állított ki számlát.
- **Prerequisites:** Egy kiállított (nem piszkozat, nem díjbekérő) számla.
- **App route:** `/invoices` · **Keywords:** sztornó, sztorno, storno, érvénytelenítés, ervenytelenites, törlés, visszavonás, rontott számla, hibás számla, cancel invoice, void
- **Sign-off — ellenőrizendő:** legal wording — owner approval before recording. Sztornó lives in the invoice detail's danger zone (`DangerZone` in `app/(app)/invoices/[id]/index.tsx`), not in the „Továbbiak" overflow menu.

| Chapter | Start |
|---|---|
| Bevezető: törlés helyett sztornó | 0:00 |
| A számla megnyitása | 0:25 |
| Sztornó létrehozása | 0:50 |
| Mi látszik utána? | 1:30 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Számlalista, egy kiállított számla. | „Kiállított számlát nem lehet törölni vagy átírni. Ha hibás, sztornó számlával érvénytelenítheted. Megmutatjuk, hogyan." |
| 0:25 | Számla megnyitása; görgetés az adatlap aljára, a „Visszafordíthatatlan műveletek" részhez. | „Nyisd meg a számlát. A sztornót a visszafordíthatatlan műveletek között találod — nem véletlenül: ezt nem lehet visszavonni." |
| 0:50 | „Sztornó számla létrehozása" párbeszédablak → „Sztornó létrehozása". | „Kattints a sztornó létrehozására, és erősítsd meg. Az InvoHub elkészít egy új bizonylatot, amely az eredeti tételeit negatív előjellel tartalmazza, és saját sorszámot kap." |
| 1:30 | Visszajelzés: „Sztornó létrehozva: …"; az eredeti számla állapota és a kapcsolt sztornó linkje. | „Az eredeti számlán ezután látod, hogy sztornózva lett, és egy kattintással megnyithatod a sztornó bizonylatot is. Ha kell, most kiállíthatod helyesen az új számlát." |
| 2:00 | Felirat: „Ez használati útmutató, nem adótanácsadás." | „Ha csak egy-egy adatot kell javítanod, nézd meg a helyesbítő számláról szóló videót. A díjbekérő nem számla, ezért azt nem lehet sztornózni." |

**Steps:** 1. Nyisd meg a hibás számlát a **Számlák** listából. 2. Görgess az adatlapon a **Visszafordíthatatlan műveletek** részhez. 3. Válaszd a sztornót, majd a párbeszédablakban kattints a **Sztornó létrehozása** gombra. 4. Ellenőrizd az elkészült sztornó bizonylatot. 5. Ha szükséges, állíts ki új, helyes számlát.

**Related:** `helyesbito-szamla`, `szamla-kiallitasa`, `nav-online-szamla-bekotese`

---

### 8. Helyesbítő számla készítése — `helyesbito-szamla`

- **Goal:** Egy kiállított számla adatainak módosítása helyesbítő számlával.
- **Audience:** Aki egy tételt, mennyiséget vagy árat rontott el egy már kiállított számlán.
- **Prerequisites:** Egy kiállított számla (díjbekérőre nem készíthető).
- **App route:** `/invoices` · **Keywords:** helyesbítő, helyesbito, módosító számla, modosito, javítás, korrekció, számla módosítása, correction, modify invoice, különbözet
- **Sign-off — ellenőrizendő:** legal wording — owner approval before recording. (Owner decision 2026-09-22: helyesbítő uses difference lines.) Labels from `invoices.correction.*` in `hu.ts`: action „Helyesbítő számla", dialog „Helyesbítő számla létrehozása", confirm **„Piszkozat létrehozása"**.

| Chapter | Start |
|---|---|
| Bevezető: sztornó vagy helyesbítő? | 0:00 |
| Helyesbítő indítása | 0:30 |
| Piszkozat: ellentételezett sorok és másolatok | 1:00 |
| Amit helyesbítővel nem lehet: a felek | 1:40 |
| Kiállítás és kapcsolat az eredetivel | 2:00 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Kiállított számla adatlapja. | „Ha egy kiállított számlán csak egy részlet hibás — például a mennyiség vagy az ár —, helyesbítő számlát készíthetsz. Ilyenkor az eredeti számla érvényben marad, a helyesbítő pedig a különbséget rögzíti." |
| 0:30 | Adatlap → „Helyesbítő számla" → „Helyesbítő számla létrehozása" párbeszédablak → „Piszkozat létrehozása". | „Nyisd meg az érintett számlát, válaszd a Helyesbítő számla lehetőséget, majd kattints a Piszkozat létrehozása gombra. Ekkor még semmi nincs kiállítva: egy piszkozat készül." |
| 1:00 | Piszkozat a szerkesztőben, hivatkozás az eredeti számlára; minden eredeti tétel kétszer: ellentételezve (negatív) és másolatként; egy másolat átírása; egy változatlan pár törlése. | „A piszkozatban az eredeti számla minden tétele kétszer szerepel: egyszer ellentételezve, egyszer másolatként. A másolatokat írd át a helyes értékekre. Ahol nem változott semmi, ott a párt — az ellentételezett sort és a másolatát — törölheted." |
| 1:40 | A piszkozat partneradatai. | „A helyesbítő számlával a felek nem változtathatók meg. Ha rossz vevőnek állítottad ki a számlát, sztornózd, és állíts ki újat a helyes vevőnek." *(Áfa tv. 170–171. §, ellenőrizendő)* |
| 2:00 | Előnézet → Kiállítás; az eredeti adatlapján megjelenik a kapcsolt helyesbítő. | „Nézd át az előnézetet, majd állítsd ki. A helyesbítő saját sorszámot kap, és az eredeti számla adatlapján is megjelenik." |
| 2:35 | Felirat: „Ez használati útmutató, nem adótanácsadás." | „Ha a teljes számla hibás, sztornózd, és állíts ki újat — erről külön videót találsz." |

**Steps:** 1. Nyisd meg az érintett kiállított számlát. 2. Indítsd el a **Helyesbítő számla** készítését. 3. A párbeszédablakban kattints a **Piszkozat létrehozása** gombra. 4. A piszkozatban írd át a tételek másolatait a helyes értékekre. 5. Töröld a változatlan párokat (az ellentételezett sort és a másolatát). 6. Ellenőrizd az előnézetet, majd kattints a **Kiállítás** gombra. 7. Az eredeti számla adatlapján ellenőrizd a kapcsolt helyesbítőt. Megjegyzés: a felek nem módosíthatók helyesbítővel — rossz vevő esetén sztornó és új számla kell *(Áfa tv. 170–171. §, ellenőrizendő)*.

**Related:** `sztorno-szamla`, `szamla-kiallitasa`, `email-kuldes-es-emlekeztetok`

---

### 9. Díjbekérő kiállítása és számlává alakítása — `dijbekero`

- **Goal:** Fizetés bekérése díjbekérővel, majd egy kattintással számla belőle.
- **Audience:** Aki előre kér fizetést, és csak a beérkezés után állít ki számlát.
- **Prerequisites:** Kitöltött cégadatok.
- **App route:** `/invoices/new` · **Keywords:** díjbekérő, dijbekero, proforma, pro forma, átalakítás, számla készítése ebből, convert
- **Sign-off — ellenőrizendő:** tax wording needs owner approval — in particular the előleg sentence at 1:45 (Áfa tv. 59. §; invoicing deadline 163. §).

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Díjbekérő kiállítása | 0:20 |
| Küldés a partnernek | 1:10 |
| Számla készítése a díjbekérőből | 1:45 |
| A kész számla ellenőrzése | 2:25 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Szerkesztő, típusválasztó fülek: Számla / Díjbekérő / Előlegszámla. | „A díjbekérővel fizetést kérhetsz be, mielőtt számlát állítanál ki. A díjbekérő nem számla: saját sorszámozása van, és nem megy be a NAV-hoz." |
| 0:20 | Új → Új számla → Díjbekérő fül; partner, tételek, határidő; Kiállítás. | „Indíts új bizonylatot, és felül válaszd a Díjbekérő típust. A kitöltés ugyanolyan, mint a számlánál: partner, tételek, fizetési határidő." |
| 1:10 | E-mail küldés. | „A kész díjbekérőt elküldheted e-mailben, ugyanúgy, mint egy számlát." |
| 1:45 | Díjbekérő adatlapja → „Számla készítése ebből" → „Számla piszkozat elkészült a díjbekérőből." | „Amikor megérkezett a pénz, nyisd meg a díjbekérőt, és kattints a Számla készítése ebből gombra. Az InvoHub számlapiszkozatot készít a díjbekérő adataival. Figyelj: ha a pénz a teljesítés előtt érkezik meg, az előlegnek számít, és arról előlegszámlát kell kiállítani — ezt az Előlegszámla kiállítása videóban mutatjuk meg." *(Áfa tv. 59. §; határidő: 163. §, ellenőrizendő)* |
| 2:25 | Piszkozat megnyitva, dátumok ellenőrzése, Kiállítás; a díjbekérőn „Számla megnyitása". | „Nézd át a piszkozatot, különösen a dátumokat, majd állítsd ki. A díjbekérőn ezután a Számla megnyitása gombot látod — ugyanabból a díjbekérőből nem készül véletlenül két számla." |

**Steps:** 1. Indíts új bizonylatot, és válaszd a **Díjbekérő** típust. 2. Töltsd ki a partnert, a tételeket és a fizetési határidőt, majd állítsd ki. 3. Küldd el a partnernek e-mailben. 4. Fizetés után nyisd meg a díjbekérőt, és kattints a **Számla készítése ebből** gombra. 5. Ellenőrizd a számlapiszkozatot, és kattints a **Kiállítás** gombra. Megjegyzés: ha a fizetés a teljesítés előtt érkezik, előlegszámla szükséges — lásd a 10. videót, `elolegszamla` *(Áfa tv. 59. §, 163. §, ellenőrizendő)*.

**Related:** `elolegszamla`, `szamla-kiallitasa`, `email-kuldes-es-emlekeztetok`

---

### 10. Előlegszámla kiállítása — `elolegszamla`

- **Goal:** Előlegszámla kiállítása a megkapott előlegről.
- **Audience:** Aki előleget kap egy megrendelésre.
- **Prerequisites:** Kitöltött cégadatok.
- **App route:** `/invoices/new` · **Keywords:** előleg, eloleg, előlegszámla, elolegszamla, advance, deposit, részfizetés, végszámla
- **Sign-off — ellenőrizendő:** tax wording — owner approval before recording. „Foglaló" is deliberately not a keyword: it is a different legal concept from előleg (Ptk. 6:185. §). **Scope guard:** only the advance invoice itself is covered. Whether and how a végszámla flow is shown must be verified against the shipped UI before recording; the script does not claim one exists.

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Előlegszámla típus kiválasztása | 0:20 |
| Az előleg összege és a tétel | 0:50 |
| Kiállítás és sorszám | 1:40 |
| Hol találod később? | 2:10 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Szerkesztő típusfülekkel. | „Ha egy megrendelésre előleget kapsz, arról előlegszámlát állíthatsz ki. Megmutatjuk, hol találod ezt az InvoHubban." |
| 0:20 | Új → Új számla → Előlegszámla fül. | „Indíts új bizonylatot, és felül válaszd az Előlegszámla típust." |
| 0:50 | Partner; tétel megnevezése (pl. „Előleg – weboldal készítése"); összeg, áfakulcs; fizetési mód és dátumok. | „Add meg a partnert, majd tételként az előleget: egy egyértelmű megnevezést és az összeget. Állítsd be a dátumokat és a fizetési módot." |
| 1:40 | Előnézet → Kiállítás; sorszám megjelenik. | „Ellenőrizd az előnézetet, és állítsd ki. Az előlegszámla külön sorszámtartományból kap sorszámot." |
| 2:10 | Számlalista; keresés a partner nevére vagy a sorszámra. Felirat: „Ez használati útmutató, nem adótanácsadás." | „Az előlegszámlákat a Számlák listában találod a többi bizonylat között — a partner nevére vagy a sorszámra keresve gyorsan előkerülnek. Ha a díjbekérő és az előlegszámla közti különbségre vagy kíváncsi, nézd meg a díjbekérőről szóló videót." |

**Steps:** 1. Indíts új bizonylatot, és válaszd az **Előlegszámla** típust. 2. Válaszd ki a partnert. 3. Add meg az előleg megnevezését, összegét és áfakulcsát. 4. Állítsd be a dátumokat és a fizetési módot. 5. Ellenőrizd az előnézetet, majd kattints a **Kiállítás** gombra.

**Related:** `dijbekero`, `szamla-kiallitasa`, `helyesbito-szamla`

---

### 11. Devizás számla és árfolyam — `devizas-szamla`

- **Goal:** Euróban vagy más devizában kiállított számla, a szükséges forint-árfolyammal.
- **Audience:** Aki külföldi vagy devizában fizető partnernek számláz.
- **Prerequisites:** Kitöltött cégadatok; ajánlott a partner előzetes felvétele.
- **App route:** `/invoices/new` · **Keywords:** deviza, devizás, devizas, euró, euro, EUR, USD, árfolyam, arfolyam, MNB, külföldi, kulfoldi, exchange rate, foreign currency, angol nyelvű számla, kétnyelvű
- **Sign-off — ellenőrizendő:** tax wording — owner approval before recording (exchange-rate rule: owner decision 2026-09-22). Rule stated in the script: the MNB rate valid on the day the tax liability arises, i.e. the teljesítés napja (Áfa tv. 80. §); the app suggests it (`exchangeRateHint`, „MNB árfolyam, {{date}}") and allows a manual override.

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Pénznem kiválasztása | 0:20 |
| Árfolyam megadása | 0:55 |
| A számla nyelve | 1:45 |
| Ha hiányzik az árfolyam | 2:15 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Szerkesztő, pénznem mező. | „Az InvoHubban nem csak forintban számlázhatsz. Megmutatjuk, hogyan állíts ki számlát euróban, és mire figyelj az árfolyamnál." |
| 0:20 | Pénznem váltása EUR-ra; a tételek és összegek euróban. | „A számlaszerkesztőben válaszd ki a pénznemet. Innentől az egységárakat és az összegeket ebben a devizában adod meg." |
| 0:55 | „Árfolyam (HUF-ra)" mező; automatikusan betöltött érték, kézi felülírás lehetősége. | „Devizás számlánál forintra váltó árfolyam is kell: áfás számlán az áfa összegét forintban is fel kell tüntetni. Az alkalmazandó árfolyam az adófizetési kötelezettség keletkezésének napján — vagyis a teljesítés napján — érvényes MNB-árfolyam. Az InvoHub ezt az MNB hivatalos árfolyamai közül automatikusan felajánlja, a dátummal együtt; szükség esetén felülírhatod." *(Áfa tv. 80. §, ellenőrizendő)* |
| 1:45 | A számla nyelvének váltása angolra; előnézet. | „Ha a partnered nem beszél magyarul, a számla nyelvét is átállíthatod. Az előnézetben rögtön látod az eredményt." |
| 2:15 | Számla adatlapján figyelmeztetés: hiányzó árfolyam → gomb, ami a szerkesztő árfolyam mezőjére visz. Felirat: „Ez használati útmutató, nem adótanácsadás." | „Ha egy devizás számláról hiányzik az árfolyam, az InvoHub figyelmeztet — a NAV-beküldéshez erre szükség van. A figyelmeztetésből egy kattintással a megfelelő mezőhöz jutsz." |

**Steps:** 1. Indíts új számlát, és válaszd ki a pénznemet (például EUR). 2. Add meg a tételeket a választott devizában. 3. Ellenőrizd az **Árfolyam (HUF-ra)** mezőt: a teljesítés napján érvényes MNB-árfolyamot ajánljuk fel, szükség esetén felülírhatod *(Áfa tv. 80. §, ellenőrizendő)*. 4. Szükség esetén állítsd át a számla nyelvét. 5. Ellenőrizd az előnézetet, majd kattints a **Kiállítás** gombra.

**Related:** `szamla-kiallitasa`, `partnerek-es-termekek`, `nav-online-szamla-bekotese`

---

### 12. Főoldal és számlalista: keresés, szűrés, fizetettnek jelölés — `fooldal-es-szamlalista`

- **Goal:** Egy pillantással látni, ki tartozik, és gyorsan megtalálni bármelyik számlát.
- **Audience:** Aki már több tucat számlát kiállított.
- **Prerequisites:** Néhány kiállított számla.
- **Recording note:** the list on `main` filters by status chips, period (month), NAV-hiba and search (`lib/invoices/list-query.ts`); there is **no** document-type filter — do not show or mention one.
- **App route:** `/dashboard` · **Keywords:** főoldal, fooldal, dashboard, áttekintés, kimutatás, számlalista, keresés, kereses, szűrés, szures, állapot, lejárt, fizetve, fizetettnek jelölés, kifizetve, hátralék, paid, overdue, search, filter

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| A főoldal mutatói | 0:15 |
| Következő teendők | 0:50 |
| Keresés és szűrés a számlák között | 1:25 |
| Fizetettnek jelölés | 2:15 |
| Keresés az egész appban | 2:45 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Főoldal. | „A főoldalon egy pillantással látod, hogy áll a vállalkozásod számlázása." |
| 0:15 | Mutatókártyák; kattintás a „Lejárt" kártyára → szűrt számlalista. | „A felső kártyák a kiállított, a kifizetetlen és a lejárt számláidat összegzik. Bármelyikre kattintva a megfelelően szűrt listához jutsz." |
| 0:50 | „Következő teendők" blokk. | „Alatta a következő teendőidet találod — például a lejárt számlákat, amelyekre érdemes emlékeztetőt küldeni." |
| 1:25 | Számlák: keresőmező (partner neve, sorszám), állapotcímkék (pl. Lejárt, Fizetve), időszakválasztó. | „A Számlák listában kereshetsz partnerre vagy sorszámra, az állapotcímkékkel pedig egy kattintással szűrhetsz — például a lejárt számlákra. Az időszakválasztóval egy adott hónapra szűkítheted a listát." |
| 2:15 | Sor menü → „Fizetettnek jelölés"; állapot „Fizetve"-re vált. | „Ha megérkezett a pénz, jelöld a számlát fizetettnek — a listából vagy a számla adatlapjáról. Így a főoldal mutatói mindig pontosak maradnak." |
| 2:45 | Felső keresőmező: találatok csoportosítva (számlák, partnerek, termékek). | „A felső keresővel az egész appban kereshetsz egyszerre: számlák, partnerek és termékek között. Ékezet nélkül is megtalálja, amit keresel." |

**Steps:** 1. Nyisd meg a **Főoldalt**, és nézd át a mutatókártyákat. 2. Kattints egy kártyára a szűrt számlalistához. 3. A **Számlák** listában keress partnerre vagy sorszámra. 4. Szűrj az állapotcímkékkel és az időszakválasztóval. 5. A beérkezett fizetésnél válaszd a **Fizetettnek jelölés** lehetőséget. 6. Bármit megtalálsz a felső keresővel is.

**Related:** `email-kuldes-es-emlekeztetok`, `tomeges-feltoltes-es-export`, `szamla-kiallitasa`

---

### 13. Tömeges feltöltés és adatexport — `tomeges-feltoltes-es-export`

- **Goal:** Sok bizonylat létrehozása egy fájlból, és az adatok letöltése CSV-ben.
- **Audience:** Aki havonta sok hasonló számlát állít ki, vagy adatot adna át (például a könyvelőjének).
- **Prerequisites:** Kitöltött cégadatok; a feltöltés a webes alkalmazásban érhető el.
- **App route:** `/bulk` · **Keywords:** tömeges, tomeges, feltöltés, feltoltes, CSV, Excel, xlsx, mintafájl, sablon, import, bulk upload, export, adatexport, letöltés, letoltes, könyvelő, kimutatás

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Mintafájl letöltése | 0:20 |
| A fájl kitöltése | 0:50 |
| Feltöltés és ellenőrzés | 1:40 |
| Adatexport CSV-be | 2:40 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Tömeges feltöltés oldal. | „Ha egyszerre sok számlát, díjbekérőt, előlegszámlát vagy nyugtát kell kiállítanod, nem kell egyesével felvinned őket." |
| 0:20 | „1. Töltsd le a mintafájlt" → „Mintafájl letöltése (CSV)". | „A Tömeges feltöltés oldalon először töltsd le a mintafájlt." |
| 0:50 | Táblázatkezelő: sorok kitöltése. | „Egy sor egy bizonylat, egyetlen tétellel. Amit üresen hagysz, oda a számlázási beállításaid alapértékei kerülnek. Több tételes számlát a szokásos űrlapon készíts." |
| 1:40 | „2. Töltsd fel a kitöltött fájlt" → „3. Ellenőrzés és létrehozás": összegzés, „Rendben" / „Hibás" sorok. | „Töltsd fel a kitöltött CSV- vagy Excel-fájlt. Az InvoHub soronként ellenőrzi: látod, melyik rendben van, és melyikben mi a hiba. Csak a hibátlan sorokból jön létre bizonylat." |
| 2:40 | Adatexport: „Mit szeretnél exportálni?" (Számlák / Nyugták / Partnerek / Termékek), szűrők, sorok száma, letöltés. | „A másik irány az Adatexport. Válaszd ki, mit töltenél le, szűrj dátumra vagy állapotra, és már viheted is a CSV-t — Excelben közvetlenül megnyílik." |

**Steps:** 1. Nyisd meg a **Tömeges feltöltés** oldalt, és töltsd le a mintafájlt. 2. Töltsd ki: egy sor = egy bizonylat. 3. Töltsd fel a fájlt (CSV vagy Excel). 4. Nézd át az ellenőrzés eredményét, javítsd a hibás sorokat. 5. Hozd létre a bizonylatokat. 6. Letöltéshez nyisd meg az **Adatexport** oldalt, válassz adatkört és szűrőket, majd töltsd le a CSV-t.

**Related:** `partnerek-es-termekek`, `fooldal-es-szamlalista`, `api-kulcsok`

---

### 14. Csapattagok és szerepkörök — `csapattagok-es-szerepkorok`

- **Goal:** Hozzáférés adása a könyvelődnek vagy egy munkatársnak, a megfelelő jogosultsággal.
- **Audience:** Fióktulajdonos, aki nem egyedül dolgozik.
- **Prerequisites:** Tulajdonos vagy Adminisztrátor szerepkör.
- **App route:** `/settings/access` · **Keywords:** csapat, csapattag, munkatárs, könyvelő, konyvelo, hozzáférés, hozzaferes, jogosultság, szerepkör, szerepkor, meghívás, meghivo, admin, megtekintő, team, roles, invite, permissions

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| A szerepkörök | 0:20 |
| Meghívás e-mailben | 1:00 |
| Szerepkör módosítása, hozzáférés visszavonása | 1:45 |
| Váltás több számlázófiók között | 2:15 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Beállítások → Hozzáférések. | „Ha a könyvelőd vagy egy munkatársad is dolgozna a fiókodban, nem kell megosztanod a jelszavadat. Adj neki saját hozzáférést." |
| 0:20 | Szerepkörválasztó a leírásokkal. | „Három szerepkör közül választhatsz. Az Adminisztrátor mindent megtehet, a hozzáférések kezelését is. A Könyvelő bizonylatokat, partnereket és termékeket kezelhet, és exportálhat — a cégadatokhoz, a NAV-beállításokhoz és az API-kulcsokhoz nem fér hozzá. A Megtekintő csak olvashat és letölthet." |
| 1:00 | E-mail-cím + szerepkör → „Meghívás e-mailben". | „Írd be az e-mail-címét, válaszd ki a szerepkört, és küldd el a meghívót. Az illető a levélben kapott linken csatlakozik." |
| 1:45 | Tag sorában szerepkör váltása; hozzáférés visszavonása megerősítéssel. | „A szerepkört később módosíthatod, a hozzáférést pedig bármikor visszavonhatod." |
| 2:15 | Fiókváltó; jelzés: „Itt dolgozol: … — … jogosultsággal." | „Ha téged hívtak meg más fiókjába, a fiókváltóval léphetsz át. Felül mindig látod, melyik fiókban és milyen jogosultsággal dolgozol." |

**Steps:** 1. Nyisd meg a **Beállítások › Hozzáférések** oldalt. 2. Írd be a meghívandó személy e-mail-címét. 3. Válassz szerepkört: Adminisztrátor, Könyvelő vagy Megtekintő. 4. Kattints a **Meghívás e-mailben** gombra. 5. Szükség esetén módosítsd a szerepkört, vagy vond vissza a hozzáférést.

**Related:** `cegadatok-es-fiok-beallitasa`, `api-kulcsok`, `tomeges-feltoltes-es-export`

---

### 15. API-kulcsok létrehozása — `api-kulcsok`

- **Goal:** API-kulcspár létrehozása, hogy egy saját rendszer vagy fejlesztő számlát állíthasson ki az InvoHubon keresztül.
- **Audience:** Vállalkozó fejlesztővel, vagy maga a fejlesztő.
- **Prerequisites:** Tulajdonos vagy Adminisztrátor szerepkör.
- **App route:** `/settings/api-keys` · **Keywords:** API, api kulcs, API-kulcs, kulcspár, titkos kulcs, secret, token, integráció, fejlesztő, fejleszto, developer, dokumentáció, REST, automatizálás

| Chapter | Start |
|---|---|
| Bevezető | 0:00 |
| Új kulcspár generálása | 0:20 |
| A titkos kulcs mentése | 0:50 |
| Kulcs visszavonása | 1:30 |
| A fejlesztői dokumentáció | 1:50 |

| Scene | On screen | Narration (hu) |
|---|---|---|
| 0:00 | Beállítások → API-kulcsok. | „Az InvoHub API-jával a saját rendszered is kiállíthat számlát. Ehhez API-kulcsra van szükség." |
| 0:20 | „Új kulcspár generálása". | „A Beállítások, API-kulcsok oldalon kattints az Új kulcspár generálása gombra." |
| 0:50 | „Új API kulcs — mentsd el most" panel; másolás gombok (értékek kitakarva). | „Figyelem: a titkos kulcs csak most, egyszer jelenik meg. Másold ki mindkét értéket, és tárold biztonságos helyen, például jelszókezelőben. Ne küldd el e-mailben vagy csevegésben." |
| 1:30 | Kulcs visszavonása megerősítéssel. | „Ha egy kulcsra már nincs szükség, vagy illetéktelen kézbe kerülhetett, vond vissza. A visszavont kulccsal azonnal megszűnik a hozzáférés." |
| 1:50 | Nyilvános fejlesztői oldal (`/developers`). | „A végpontok leírását és a példákat a fejlesztői dokumentációban találod. Ezt a linket add át a fejlesztődnek." |

**Steps:** 1. Nyisd meg a **Beállítások › API-kulcsok** oldalt. 2. Kattints az **Új kulcspár generálása** gombra. 3. Másold ki és mentsd el biztonságos helyre mindkét értéket — a titkos kulcs csak egyszer látható. 4. Add meg a kulcsot a saját rendszeredben. 5. A nem használt kulcsot vond vissza.

**Related:** `csapattagok-es-szerepkorok`, `tomeges-feltoltes-es-export`, `cegadatok-es-fiok-beallitasa`

**Recording note:** never show a real secret. Use a key that is revoked before the video is published, and blur it anyway.

---

### Prepared, hidden: `status: "coming_soon"`

These four entries live in the content file so that launching the feature is a one-line
status flip plus a script review. Until then they are invisible everywhere (see §2). Their
UI is not on `main`, so the scenes below are **outlines**; the full scene-by-scene script
must be rewritten against the shipped screens (and `reviewedAt` set) as part of each
feature's own launch PR. That PR also adds the video to the relevant `related` lists.

#### 16. Fizetési link Barionnal — `barion-fizetesi-link` (coming_soon)

- **Goal:** Bankkártyás fizetési link készítése egy számlához. **Audience:** aki online fizetést is elfogadna. **Prerequisites:** Barion-fiók és POS-kulcs; kiállított számla. **App route:** `/invoices`.
- **Blocked by:** `lib/payments/barion.ts` is a stub; `REAL_PROVIDER_IMPLEMENTATIONS` is empty.
- **Keywords:** Barion, fizetési link, bankkártya, kartyas fizetes, online fizetés, payment link
- **Chapters:** Bevezető 0:00 · Barion összekapcsolása 0:20 · Link létrehozása egy számlához 1:00 · Link elküldése 1:40 · Fizetés visszaigazolása 2:05
- **Outline:** (1) „Ha a partnered bankkártyával fizetne, küldhetsz neki fizetési linket." (2) A Barion-kapcsolat beállítása. (3) Számla adatlapja → Továbbiak → „Fizetési link (Barion)". (4) A link másolása vagy elküldése a számlával. (5) Mi történik sikeres fizetés után.
- **Steps:** 1. Kapcsold össze a Barion-fiókodat. 2. Nyisd meg a számlát. 3. Válaszd a **Fizetési link (Barion)** lehetőséget. 4. Küldd el a linket a partnernek. 5. Ellenőrizd a fizetés állapotát.

#### 17. Banki kivonat importálása és befizetések párosítása — `banki-kivonat-importalasa` (coming_soon)

- **Goal:** A netbankból letöltött kivonat feltöltése, hogy az InvoHub megmutassa, melyik számlára jött fizetés. **Audience:** aki átutalással kap fizetést. **Prerequisites:** camt.053 vagy CSV kivonat. **App route:** TBD (no route on `main`).
- **Blocked by:** Phase 2; only `lib/bank-matching/*` exists. Must keep the rule: only exact, unambiguous matches auto-confirm, everything else goes to the review queue — the video must say so.
- **Keywords:** bank, banki kivonat, kivonat, camt.053, CSV, párosítás, parositas, befizetés, utalás, OTP, Revolut, Wise
- **Chapters:** Bevezető 0:00 · Kivonat letöltése a netbankból 0:20 · Feltöltés 0:55 · Az összegzés értelmezése 1:30 · Párosításra váró tételek 2:10 · Automatikus párosítás visszavonása 3:00
- **Outline:** (1) „Nem kell egyesével fizetettnek jelölnöd a számláidat." (2) Csak fájlt kérünk, banki jelszót soha. (3) Feltöltés és összegzés: automatikusan párosítva / párosításra vár / nincs találat / figyelmen kívül. (4) Az ellenőrzési sor: jelöltek, jóváhagyás, elutasítás. (5) Visszavonás.
- **Steps:** 1. Töltsd le a kivonatot a netbankodból. 2. Töltsd fel az InvoHubba. 3. Nézd át az összegzést. 4. Hagyd jóvá vagy javítsd a párosításra váró tételeket. 5. Szükség esetén vond vissza a párosítást.

#### 18. Az AI asszisztens használata — `ai-asszisztens` (coming_soon)

- **Goal:** Kérdezni és bizonylatot előkészíttetni az asszisztenssel. **Audience:** minden felhasználó. **Prerequisites:** nincs. **App route:** TBD (no code on `main`).
- **Keywords:** asszisztens, AI, mesterséges intelligencia, chat, csevegés, kérdés, segítség, assistant
- **Chapters:** Bevezető 0:00 · Kérdés feltevése 0:20 · Számla előkészítése szöveges kéréssel 0:55 · Megerősítés: semmi nem megy ki jóváhagyás nélkül 1:35 · Mentett beszélgetések 2:05
- **Outline:** (1) Hol találod a felső sávban. (2) Kérdés és GYIK-alapú válasz. (3) „Állíts ki számlát X-nek" → előnézeti kártya. (4) A megerősítő lépés hangsúlyozása. (5) Korábbi beszélgetések. A script must not present the assistant as tax advice.
- **Steps:** 1. Nyisd meg az asszisztenst. 2. Írd le, mit szeretnél. 3. Ellenőrizd az előnézetet. 4. Hagyd jóvá vagy módosítsd. 5. Keresd vissza a korábbi beszélgetést.

#### 19. Webshop-bővítmény (WooCommerce) beállítása — `webshop-bovitmeny-beallitasa` (coming_soon)

- **Goal:** A webshop összekötése az InvoHubbal, hogy a rendelésekből számla készüljön. **Audience:** WooCommerce-webshopot üzemeltető vállalkozó. **Prerequisites:** WordPress admin hozzáférés; InvoHub API-kulcs (15. videó). **App route:** TBD (no code on `main`).
- **Note:** this is the "bővítménybeállítás" the owner named first. When it ships it should take `order: 1`–`3` (owner decides) and the visible list becomes 16.
- **Keywords:** bővítmény, bovitmeny, plugin, WooCommerce, WordPress, webshop, webáruház, rendelés, automatikus számlázás, integráció
- **Chapters:** Bevezető 0:00 · A bővítmény telepítése WordPressben 0:25 · API-kulcs létrehozása és beillesztése 1:10 · Számlázási szabályok 2:00 · Próbarendelés 2:50 · Ellenőrizendő számlák az InvoHubban 3:25
- **Outline:** (1) Mit csinál a bővítmény. (2) Telepítés és aktiválás. (3) Kulcspár generálása az InvoHubban, beillesztés a WP-adminban, kapcsolat tesztelése. (4) Mikor készüljön számla, „Cégként vásárolok" mező. (5) Próbarendelés. (6) A webshopból érkezett, ellenőrizendő számlák listája.
- **Steps:** 1. Telepítsd és aktiváld a bővítményt. 2. Generálj API-kulcsot az InvoHubban. 3. Illeszd be a kulcsot a bővítmény beállításaiba, és teszteld a kapcsolatot. 4. Állítsd be, mikor készüljön számla. 5. Adj le egy próbarendelést. 6. Ellenőrizd a számlát az InvoHubban.

---

## 4. Search

Client-side, synchronous, no network, no dependency. The whole corpus is 15 short
documents (well under 100 KB of text), so a prebuilt in-memory index is plenty.

### 4.1 Folding (accent-insensitive Hungarian)

Reuse the folding already in `lib/search/global-search.ts` (`foldChar` / `fold`: NFD,
strip combining marks, lowercase, with an origin map back to the original characters).
Those two are module-private today: **PR 1 moves them to `lib/search/fold.ts`** and
re-exports them, with `global-search.ts` importing from there (no behaviour change; its
tests keep passing).

- "szamla" → finds "számla"; "ARFOLYAM" → "árfolyam"; "ő/ű" fold to "o/u".
- Punctuation and hyphens are treated as spaces when tokenising ("e-mail" = "e mail" =
  "email" — the index also stores the hyphen-less joined form).

### 4.2 Index

Built once (module-level memo) from `listHelpVideos()` — so `coming_soon` entries are never
indexed. One record per searchable field instance:

| Field | Weight | Carries a timestamp? |
|---|---|---|
| `title` | 10 | no → links to the video start |
| `keywords` (synonyms) | 8 | no |
| `goal` | 5 | no |
| chapter `title` | 6 | yes, `startSeconds` |
| step `text` | 4 | `atSeconds` if set |
| transcript cue `text` | 2 | yes, `startSeconds` |

Both `hu` and `en` strings are indexed regardless of UI language (people search in either).

### 4.3 Matching

1. Fold the query, split on whitespace → terms. Queries shorter than 2 characters (after
   trim) do not search (same `MIN_QUERY_LENGTH` as global search).
2. A term matches a field when the folded field contains it. A match at a word start
   scores ×1.5; an exact whole-word match ×2.
3. **Suffix fallback for Hungarian inflection:** if a term of ≥5 characters matches nothing
   anywhere, retry it with the last 1, then 2 characters removed (never below 4). This
   makes "számlát", "számlák", "nyugtát", "partnernek" find their stems without a stemmer.
   Results found this way are scored ×0.8.
4. **AND across terms at video level:** a video is a result only if every term matches in
   at least one of its fields. (Fallback: if AND yields nothing, show OR results under the
   heading "Nincs pontos találat — ezek hasonlók:".)

### 4.4 Ranking

`score(video) = Σ over terms of the best (weight × position multiplier) per field kind`,
plus +3 if all terms match inside the title. Ties → lower `order` (more important) first.
Results are **grouped by video**; inside a video up to 3 time-stamped hits (chapters first,
then steps, then transcript cues, each by score then time), with "+N további találat" when
more exist.

### 4.5 Result shape and highlighting

```ts
// lib/help/search.ts
export type HelpHitKind = "chapter" | "step" | "transcript";
export type HelpHit = {
  kind: HelpHitKind;
  /** null → link to the start of the video. */
  atSeconds: number | null;
  /** ≤160 chars, cut on word boundaries around the first match, "…" at cut ends. */
  snippet: string;
  segments: HighlightSegment[]; // from highlightSegments(snippet, term) merged across terms
};
export type HelpSearchResult = {
  video: HelpVideo;
  score: number;
  titleSegments: HighlightSegment[];
  matchedKeyword: string | null; // shown as "Találat erre: «proforma»" when only a synonym matched
  hits: HelpHit[];
  moreHits: number;
};
export function searchHelp(query: string, locale: HelpLocale): { results: HelpSearchResult[]; exact: boolean };
```

Highlight = `<mark>` on web / a `Text` span on native: background `#FFE9A8`, text
`#212325`, font-weight 600, radius 3 — never colour alone (weight changes too). Snippets
show the text in the UI language when that language matched, otherwise the language that
matched.

### 4.6 Deep links

Every hit links to `helpVideo(slug, { t: atSeconds, q })`. On arrival: the matching chapter
chip is selected, the transcript scrolls to the cue at or before `t` and marks it as current
(`aria-current="true"`), `q` matches stay highlighted in transcript and steps, and — when a
real video exists — the player seeks to `t` without autoplaying sound (browser policy and
courtesy; the play button gets focus).

### 4.7 Input behaviour and states

- Search field: `role="searchbox"`, label "Keresés a súgóban", placeholder "Keresés: pl.
  sztornó, árfolyam, NAV", clear button (44×44, `aria-label="Keresés törlése"`), `/` focuses
  it when focus is inside the help screen (not a global key handler), `Esc` clears.
- Debounce 150 ms; URL `q` updated with `router.setParams` (replace, not push, while
  typing; one history entry per search session).
- A polite live region announces "N videóban van találat" / "Nincs találat".

| State | What shows |
|---|---|
| No query | Normal two-pane screen (TOC + selected video). |
| Typing, < 2 chars | Unchanged screen; hint under the field: "Írj be legalább 2 karaktert." |
| Results | Header "**N** videóban van találat erre: «q»", result cards (see board HelpSearch). The TOC stays, dimming videos with no match (opacity is not the only cue: matching rows get a count badge). |
| Similar only (OR fallback) | Header "Nincs pontos találat erre: «q» — ezek hasonlók:". |
| No results | Illustration-free empty state: title "Nincs találat erre: «q»", text "Próbáld rövidebben vagy másik szóval — ékezet nélkül is kereshetsz.", then "Gyakori témák" chips (Számla kiállítása, Nyugta, Sztornó, NAV bekötése, E-mail küldés) and, **only if `getSupportEmail()` returns an address**, "Nem találod? Írj nekünk" (mailto). No invented address. |
| `coming_soon` term searched (e.g. "barion", "webshop") | Plain no-results state. No "coming soon" teaser — CLAUDE.md allows "coming soon" language at most, and the owner spec of 2026-10-21 says no future-feature marketing. |

---

## 5. Player

One component, `HelpPlayer`, with two modes decided by `video.videoUrl`.

### 5.1 Placeholder mode (`videoUrl === null`) — what PR 1 ships

- A 16:9 **poster**: navy `#131F4A` surface, radius 12, the brand mark as a watermark at
  ≤8% opacity (`BrandTexture variant="mark"`), centred content: pill "Hamarosan" (pale
  blue `#D9E7FF` on navy text), the video title in the heading font, one line "A videó
  készül. Addig lent megtalálod a teljes útmutatót lépésről lépésre.", and a primary button
  "Ugrás a lépésekhez" that moves focus to the steps heading. Bottom-left meta: "Tervezett
  hossz: 4:10".
- No fake play button, no fake scrubber: nothing that looks playable.
- Below it, everything is real and useful today: chapters (as an outline — clicking one
  scrolls the transcript to that time instead of seeking), numbered steps, full transcript,
  "Megnyitás az appban" button to `appRoute`, related videos.
- The steps card is visually primary in this mode (it is listed before the transcript and
  is open by default on mobile).

### 5.2 Video mode (`videoUrl` set) — PR 2

- Web: native `<video controls preload="metadata" playsInline poster>` for `videoHost:
  "file" | "mux"`; a privacy-friendly embed for YouTube (`youtube-nocookie.com`, loaded
  only after the user clicks the poster — no third-party request before consent) or Vimeo.
  Native: `expo-video`. The component API is identical: `seekTo(seconds)`,
  `onTimeUpdate(seconds)`.
- **Captions:** generated from the transcript with `toWebVtt()` → `<track kind="captions"
  srclang="hu" default>` plus `en` when translated. For YouTube, the same VTT is uploaded
  as the caption file. Captions are on by default (videos must be understandable muted).
- **Transcript sync:** the cue containing the current time gets `aria-current` and a pale
  blue background; it auto-scrolls into view only while the user has not scrolled the
  transcript manually in the last 5 s. Clicking a cue timestamp seeks.
- **Chapters:** chips under the player; the active one follows playback.

### 5.3 Keyboard and accessibility

- Tab order: search → TOC → player → chapter chips → "Megnyitás az appban" → steps →
  transcript → related. A "Ugrás a videóhoz" skip link is the first focusable element in
  the TOC nav.
- TOC is `<nav aria-label="Súgó tartalomjegyzék">` with one `<h2>` per topic and a list of
  links; the selected video has `aria-current="page"`. Topics are **not** collapsible on
  desktop (15 items fit; collapsing hides search targets).
- Player keys **only while the player has focus** (no global keydown): Space / K
  play-pause, ← / → ±5 s, ↑ / ↓ volume, M mute, C captions, F fullscreen, 0–9 jump to
  0–90 %. Native controls already provide most of these on web.
- Chapter chips and transcript timestamps are real buttons with labels like "Ugrás ide:
  1:05 — Tételek és áfa".
- Every interactive target ≥44×44. Focus ring: 2 px `#3F6BC4`, 2 px offset. Text contrast
  ≥4.5:1 (muted text `#5B5D61` on white passes).
- `prefers-reduced-motion`: no smooth scrolling of the transcript.
- Web follows AGENTS.md: `className` only, no style arrays, `webDomProps` on `*.web.tsx`,
  no `ListEmptyComponent` JSX — early return for empty states.

### 5.4 Mobile (<768)

- `/help` is the **list page**: header "Súgó", search field, then the topics as section
  headings with their videos as 56 px rows (title + duration). No player.
- `/help/[slug]`: back arrow to `/help`; sticky row under the header with a full-width
  "select-like" button showing the current topic and video ("Bizonylatok kiállítása ·
  Számla kiállítása ▾"). Tapping it opens the **TOC bottom sheet** (same sheet pattern as
  `MoreSheet`): search field on top, grouped list, current item marked. This satisfies "TOC
  becomes a drawer or a top select" with one control.
- Player/poster is full-bleed 16:9 at the top (375 → 375×211). Title, meta and the
  "Megnyitás az appban" button follow; chapters are a horizontally scrolling chip row;
  then a segmented control **Lépések | Átirat** (steps first), then related videos as a
  vertical list. Bottom tab bar stays.
- Search results on mobile replace the list on `/help?q=…` with the same result cards,
  single column.

---

## 6. Boards (text description for a builder who cannot open the canvas)

Canvas artifact `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row at y = 27600 (x = 0 / 1520 / 3040 / 4560) under the title
note "Súgó / Videótár — kereshető videós súgó". Four boards:
`HelpDesktop.dc.html`, `HelpSearch.dc.html`, `HelpPlaceholder.dc.html`, `HelpMobile.dc.html`.

### Shared tokens (Dóri's, as used on every existing app board)

| Token | Value |
|---|---|
| Page background | `#F6F6F8` |
| Card | `#FFFFFF`, border 1 px `#E6E8EC`, radius 12, padding 20–24 |
| Text / muted | `#212325` / `#5B5D61` |
| Strong border (inputs, secondary buttons) | `#C9CDD4` |
| Primary (buttons, links, focus ring) | `#3F6BC4`; hover / navy text `#131F4A` |
| Sidebar | `#131F4A`, 240 wide, items 44 high, radius 8, active `rgba(100,149,237,0.28)`, text `#F6F6F8` |
| Soft blue fill (selected row, current cue) | `#EEF3FF` |
| Neutral pill / info box | `#EEF0F4` |
| "Hamarosan" pill | bg `#D9E7FF`, text `#131F4A` |
| Search highlight | bg `#FFE9A8`, text `#212325`, weight 600, radius 3 |
| Fonts | headings Stack Sans Notch 700; body Stack Sans Text 400/600 |
| Type scale | h1 26; card h2 17; video title 22; body 14–15 (line-height 1.5); meta 13; labels 12 |
| Buttons | height 44, radius 8, 14/600; primary filled `#3F6BC4`/white; secondary white with `#C9CDD4` border |
| Icons | lucide-style 2 px stroke, 16–20 px |

In code these map to the existing NativeWind theme tokens (`bg-background`, card and
border utilities, `font-heading`); do not hardcode hexes that already have a token.

### Board 1 — `HelpDesktop` (1440 × 1760): video available

The target state once recordings exist. Selected video: Számla kiállítása.

- **Frame:** sidebar 240 (Főoldal, Számlák, Nyugták, Partnerek, Termékek, Beállítások,
  divider, **Súgó** active, E-mail szerkesztő, Adatexport, Tömeges feltöltés). Main area
  1200 wide, padding 32 top/bottom, 48 left/right → 1104 content width.
- **Header row:** left: h1 "Súgó" + lead "Rövid videók és lépésről lépésre útmutatók az
  InvoHub legfontosabb funkcióihoz." Right: search field 400 × 44 (search icon, placeholder
  "Keresés: pl. sztornó, árfolyam, NAV", "/" key hint).
- **Two columns, gap 24:** TOC 300 fixed · content 780.
- **TOC card (300, padding 12, sticky top 24):** five topic headings (12 px, 700,
  uppercase-free, muted, letter-spacing 0.04em, padding 12/12/6) each followed by its video
  rows. Row: min-height 44, padding 8/12, radius 8, 14 px title (wraps to two lines), right:
  duration in 12 px tabular muted. Selected row: `#EEF3FF` fill, title 600 `#131F4A`, 3 px
  `#3F6BC4` bar is **not** used (no left-border accents) — a 16 px play icon on the left
  marks it instead. Counts: Első lépések 3, Bizonylatok kiállítása 5, Javítás és
  érvénytelenítés 2, Küldés és áttekintés 2, Adatok és csapat 3.
- **Content column (780):**
  1. Breadcrumb 13 px: "Súgó › Bizonylatok kiállítása › Számla kiállítása".
  2. **Player** 780 × 439 (16:9), radius 12, dark frame (`#0E1838`) showing a still of the
     app; centre 72 px round play button (white, navy icon); bottom control bar 48 high:
     play, time "1:05 / 4:10", scrubber with chapter tick marks, CC (on), volume,
     fullscreen. Caption line above the bar: "Jöhetnek a tételek. Írd be a megnevezést, a
     mennyiséget és a nettó egységárat."
  3. **Title row:** left: video title 22/700 "Számla kiállítása"; under it meta 13 muted:
     "4:10 · 6 fejezet · Frissítve: 2026. 12. 05."; under it the goal line 15 px. Right:
     secondary button "Megnyitás az appban" (external-arrow icon) → `/invoices/new`, and a
     44 px icon button "Link másolása".
  4. **Chapter chips** (wrap, gap 8): each chip 36 high inside a 44 hit area, radius 999,
     "0:00 Bevezető", "0:20 Partner kiválasztása", **"1:05 Tételek és áfa"** (active: filled
     `#131F4A`, white text), "2:10 Dátumok és fizetési mód", "2:50 Előnézet és kiállítás",
     "3:35 Mi történik kiállítás után?". Inactive: white, `#C9CDD4` border.
  5. **Two cards side by side, gap 24** (each 378 wide, padding 24):
     - **"Lépésről lépésre"**: ordered list, each item a 28 px numbered circle (`#EEF3FF`,
       navy number, 13/700) + 14 px text; the 7 steps of video 1; step 3 is marked current
       (soft blue row). Footer hint 13 muted: "A lépések a videó nélkül is követhetők."
     - **"Átirat"**: header with language toggle "HU | EN" (segmented, 32 high in 44 hit
       area) and a "Másolás" text button. Body max-height 420, scrolls in code (the board shows 8 cues unclipped); rows: timestamp
       button (13, `#3F6BC4`, tabular, 48 wide) + cue text 14. Current cue (1:05) has
       `#EEF3FF` background and `aria-current`.
  6. **"Kapcsolódó videók"**: h2 17, then 4 cards in a row (gap 16, each 183 wide): 16:9
     mini poster (navy, title initial icon), title 14/600 two lines, duration 12 muted.
     Partnerek és termékek kezelése · Számla küldése e-mailben és fizetési emlékeztetők ·
     Sztornó számla készítése · Devizás számla és árfolyam.

### Board 2 — `HelpSearch` (1440 × 1360): results with highlighted matches

Query "sztorno" typed without the accent.

- Same frame, header and TOC. The search field shows "sztorno" and a clear (×) button;
  focus ring visible.
- **TOC in search mode:** rows with matches show a yellow count pill on the right instead
  of the duration ("7 találat", "2 találat", "1 találat") and a 600-weight title; rows
  without matches are muted (`#5B5D61` text, not disabled, still links). No row is
  "selected".
- **Content column** replaces the player with:
  1. Result header 15 px: "**3** videóban van találat erre: «sztorno»" (`role="status"`) +
     text button "Keresés törlése" on the right. Sub-hint 13 muted: "Ékezet nélkül is
     keresünk: sztorno = sztornó."
  2. **Result cards** (780 wide, padding 20, gap 16 between cards). Each: left 160 × 90
     mini poster (navy, radius 8, play glyph, duration badge bottom-right); right: topic
     label 12 muted, title 17/700 as a link with the match highlighted, then up to three
     **hit rows** (min-height 44, each a link): a timestamp pill 44 wide (e.g. "0:50",
     `#EEF0F4`, 12/700 tabular), a kind label 56 wide 12 muted ("Fejezet" / "Lépés" /
     "Átirat"), and the snippet 14 px with the match in the yellow highlight. Bottom:
     "+N további találat" link when applicable.
     - Card 1 — *Javítás és érvénytelenítés* · "**Sztornó** számla készítése" · 2:20. Hits:
       `0:00 · Fejezet · Bevezető: törlés helyett «sztornó»`; `0:50 · Fejezet · «Sztornó»
       létrehozása`; `0:50 · Átirat · Kattints a «sztornó» létrehozására, és erősítsd meg.
       Az InvoHub elkészít egy új bizonylatot…`; "+4 további találat".
     - Card 2 — *Javítás és érvénytelenítés* · "Helyesbítő számla készítése" · 2:50 (no
       title match). Hits: `0:00 · Fejezet · Bevezető: «sztornó» vagy helyesbítő?`; `2:35 ·
       Átirat · Ha a teljes számla hibás, «sztornó»zd, és állíts ki újat…`.
     - Card 3 — *Bizonylatok kiállítása* · "Számla kiállítása" · 4:10. Hit: `3:10 · Átirat ·
       …innentől már nem szerkeszthető, csak «sztornó»zható vagy helyesbíthető.`
     (These are the real matches of the scripts in §3, in the ranking order of §4.4.)
  3. Under the cards, a compact **no-results specimen** in a dashed frame labelled "Üres
     állapot — ha nincs találat" (48 px round search icon on `#EEF3FF` above the title) so the builder sees it on the same board: title "Nincs találat erre:
     «xyzabc»", text "Próbáld rövidebben vagy másik szóval — ékezet nélkül is kereshetsz.",
     chip row "Gyakori témák": Számla kiállítása · Nyugta · Sztornó · NAV bekötése · E-mail
     küldés.

### Board 3 — `HelpPlaceholder` (1440 × 1900): no video yet — the state PR 1 ships

Identical frame, header, TOC and content column to board 1, with these differences:

- **Poster instead of player** (780 × 439, navy `#131F4A`, radius 12; the board draws it
  plain — in code a `BrandTexture variant="mark"` watermark at ≤8% may sit behind the
  text): centred column — pill "Hamarosan"; title 28/700 white
  "Számla kiállítása"; text 15 `#D9E7FF` "A videó készül. Addig lent megtalálod a teljes
  útmutatót lépésről lépésre."; primary button (white fill, navy text, 44 high) "Ugrás a
  lépésekhez" with a down arrow. Bottom-left 13 px `#D9E7FF`: "Tervezett hossz: 4:10". **No
  play button, no scrubber.**
- Meta line reads "Tervezett hossz: 4:10 · 6 fejezet · Szöveges útmutató".
- Chapter chips are labelled as an outline: small label above them "Miről lesz szó" and no
  chip is in the active (filled) state; clicking scrolls the transcript.
- The **steps card is wider and first**: left card 460 "Lépésről lépésre" (all 7 steps, no
  "current" marker), right card 296 "A videó szövege" (transcript, not height-capped here; timestamps in
  muted `#5B5D61` instead of link blue since there is nothing to seek yet — still links
  that scroll/anchor).
- An info box between the chips and the two cards (`#EEF0F4`, info icon, 13 px): "Ehhez a témához még nincs
  videó. A lenti lépések ugyanazt mutatják be, amit a videó fog."
- Related videos row as on board 1; each mini poster carries a small "Hamarosan" pill
  because none has a recording in PR 1.

### Board 4 — `HelpMobile` (two 375 frames side by side, 80 apart, in one 910 × 1520 board)

Frame A (left, 375): **video page in placeholder state.**

- Header 56: back arrow (44×44), title "Súgó", search icon button (44×44) on the right.
- **Topic select** row, 12 px side padding: full-width button 48 high, white, `#C9CDD4`
  border, radius 8: two-line content — 12 muted "Bizonylatok kiállítása", 14/600 "Számla
  kiállítása" — and a chevron-down. `aria-haspopup="dialog"`.
- Poster full-bleed 375 × 211 navy: pill "Hamarosan", title 18/700 white, one line 13
  `#D9E7FF` "A videó készül — lent a teljes útmutató."
- Padding 16 block: title 20/700; meta 13 muted "Tervezett hossz: 4:10 · 6 fejezet";
  full-width secondary button "Megnyitás az appban".
- Chapter chips: one horizontally scrolling row (the last chip is visibly cut to signal
  scroll).
- Segmented control (full width, 44 high): **Lépések** (selected) | Átirat.
- Steps list: 7 items, numbered circles 28, text 14, 12 gap, inside a white card.
- "Kapcsolódó videók": vertical list of 3 rows, each 64 high: 96 × 54 mini poster, title
  14/600, duration 12.
- Bottom tab bar 56: Főoldal · Számlák · Új · Partnerek · Továbbiak (Továbbiak active,
  since Súgó lives in that sheet).

Frame B (right, 375): **TOC bottom sheet open, with search.**

- The page of frame A dimmed behind a 45% navy scrim.
- Frame B is one 375 × 812 viewport. Sheet from the bottom, 700 high (≈ 86%), white, top radius 16, grab handle 36 ×
  4. Header row: title 17/700 "Témakörök" and a close button (44×44, "Bezárás").
- Search field 44 high with the text "szto"; below it the hint/announcement 12 muted "1
  videóban van találat".
- Grouped list: topic headings 12/700 muted; rows 56 high with title 14 and duration 12 on
  the right. The current video ("Számla kiállítása") has the `#EEF3FF` fill and a check
  icon. With the query active, "**Szto**rnó számla készítése" shows the highlighted match
  and the non-matching rows are muted. All five topics are visible by scrolling; the board
  shows the first three (Első lépések, Bizonylatok kiállítása, Javítás és érvénytelenítés).

---

## 7. Build split

### PR 1 — `feat/help-centre` (one Sonnet builder, TDD, no schema change, no network)

Ships the full centre in placeholder mode. Nothing here is tax/legal/NAV-production gated
in code, **but the script texts for videos 3, 4, 7, 8, 9, 10 and 11 are compliance wording**:
the PR must be opened for owner sign-off rather than auto-merged (CLAUDE.md workflow
rules), unless the owner has approved those seven texts beforehand (Q4).

**Create**

| File | Purpose |
|---|---|
| `lib/help/types.ts` | The types in §2. |
| `lib/help/topics.ts` | The 5 topics. |
| `lib/help/videos.ts` | 19 entries: 15 `live`, 4 `coming_soon`; `videoUrl: null`, `posterUrl: null` everywhere. Hungarian complete; English for titles, goals, chapters, steps. |
| `lib/help/index.ts` | Selectors in §2 (filtering `coming_soon`), `formatTimestamp`, `chapterAt`, `pickText`, `findHelpForRoute`. |
| `lib/help/search.ts` | Index + `searchHelp` (§4). |
| `lib/help/webvtt.ts` | `toWebVtt` (used by PR 2, tested now). |
| `lib/search/fold.ts` | `foldChar`, `fold` moved out of `global-search.ts`. |
| `hooks/useHelpSearch.ts` | Debounced query ↔ URL `q` ↔ `searchHelp`. |
| `app/(app)/help/_layout.tsx` | Stack for the two routes. |
| `app/(app)/help/index.tsx` | `/help` (desktop: first video; mobile: list). |
| `app/(app)/help/[slug].tsx` | `/help/[slug]`, reads `t` and `q`. |
| `components/help/HelpScreen.tsx` | Two-pane layout + responsive switch. |
| `components/help/HelpToc.tsx` | Grouped TOC (nav landmark, `aria-current`). |
| `components/help/HelpTocSheet.tsx` | Mobile bottom sheet with search. |
| `components/help/HelpSearchField.tsx` | Search box. |
| `components/help/HelpSearchResults.tsx` | Result cards + empty/similar states. |
| `components/help/HelpPlayer.tsx` | Placeholder poster now; video branch stubbed behind `videoUrl`. |
| `components/help/HelpChapters.tsx` | Chapter chips. |
| `components/help/HelpSteps.tsx` | Numbered steps. |
| `components/help/HelpTranscript.tsx` | Transcript with current-cue marking and highlights. |
| `components/help/HelpRelated.tsx` | Related videos. |
| `components/help/HelpLink.tsx` | The contextual "?" button (renders nothing when `findHelpForRoute` is null). |
| `components/help/Highlighted.tsx` | Renders `HighlightSegment[]`. |

**Edit**

- `lib/navigation.ts` (+ `lib/navigation.test.ts`): `help`, `helpVideo`, `helpSearch`.
- `lib/app-navigation.ts` (+ test): Súgó in `SIDEBAR_SECONDARY_NAV` and `MOBILE_MORE_NAV`.
- `lib/search/global-search.ts`: import fold from `lib/search/fold.ts`.
- `lib/i18n/locales/hu.ts` and `en.ts`: `nav.help`, `help.*` chrome strings (run the
  `i18n-sync` skill; the other four UI languages fall back).
- The 7 screens in §1.3: add `<HelpLink />` to their `PageHeader` actions.

**Tests (write first)**

| Test file | What it proves |
|---|---|
| `lib/help/videos.test.ts` | The content invariants listed in §2; exactly 15 `live`; the four gated slugs (`barion-fizetesi-link`, `banki-kivonat-importalasa`, `ai-asszisztens`, `webshop-bovitmeny-beallitasa`) are `coming_soon`; every `appRoute` of a live video exists in `routes`. |
| `lib/help/index.test.ts` | `listHelpVideos` excludes `coming_soon`; `getHelpVideo("barion-fizetesi-link")` is null; related lists never contain hidden videos; `findHelpForRoute("/invoices/new")` returns the most important match; `formatTimestamp(95) === "1:35"`; `chapterAt` boundaries; `pickText` fallback. |
| `lib/help/search.test.ts` | "szamla" finds "Számla kiállítása" first; "ARFOLYAM" finds the devizás video with a 0:55 chapter hit; "számlát" works through the suffix fallback; "proforma" finds Díjbekérő via keyword; two-term AND ("nav teszt"); OR fallback sets `exact: false`; "barion", "webshop", "asszisztens" return nothing; 1-char query returns nothing; highlight segments keep original accented characters; ranking tie-break by `order`; snippet ≤160 chars. |
| `lib/help/webvtt.test.ts` | Valid `WEBVTT` header, `mm:ss.000` cue times, last cue ends at `durationSeconds`, locale fallback. |
| `lib/search/fold.test.ts` | Moved fold behaviour (ő, ű, é, uppercase, origin map). Existing `global-search.test.ts` stays green untouched. |
| `hooks/useHelpSearch.test.tsx` | Debounce; `q` from the URL seeds the field; clearing removes `q`. |
| `components/help/HelpPlayer.test.tsx` | `videoUrl: null` → "Hamarosan" + the skip-to-steps button, and **no** element with a play role/label. |
| `components/help/HelpToc.test.tsx` | Groups and counts; `aria-current="page"` on the selected video; no `coming_soon` title in the tree. |
| `components/help/HelpSearchResults.test.tsx` | Result links carry `t` and `q`; no-results state; support link hidden when `getSupportEmail()` is null. |
| `components/help/HelpTranscript.test.tsx` | `t=65` marks the 1:05 cue `aria-current`; `q` highlights. |
| `components/help/HelpLink.test.tsx` | Renders for `/invoices/new`; renders nothing for a route without a live video. |
| `lib/navigation.test.ts`, `lib/app-navigation.test.ts` | New routes and nav items. |
| `e2e/help.spec.ts` (Playwright, web) | Signed in: sidebar → Súgó → first video shows; type "sztorno" → result → click a hit → URL has `t=`; 375 px: select opens the sheet; `/help/barion-fizetesi-link` shows not-found. No `CSSStyleDeclaration` console error. |

Then `npm run typecheck`, `npm run test:unit`; a reviewer agent after the build
(ux-reviewer at 375 and 1440 against §6, i18n-claims-checker for the copy).

**Out of PR 1:** real videos, the public route, empty-state links, global-search group,
full English transcripts, analytics.

### PR 2 — real video (after the owner answers Q1–Q3)

`HelpPlayer` video branch for the chosen host (+ `HelpPlayer.web.tsx` if an embed is used),
`toWebVtt` wired as caption tracks, transcript sync and seek, measured timestamps replacing
planned ones, `posterUrl`s, full English transcripts, CSP/consent handling for a
third-party host, and empty-state + global-search entry points. Recording happens outside
the repo; each recorded video is a content-only change (`videoUrl`, `durationSeconds`,
timestamps, `reviewedAt`).

### Later

Public `/sugo` (Q5), assistant citing help videos, view analytics, and flipping each
`coming_soon` entry inside its own feature's launch PR.

---

## 8. Open questions for the owner

1. **Video host.** YouTube unlisted (free, familiar, but third-party cookies/branding,
   consent needed, "unlisted" is not private) · Mux or Vimeo (paid, clean player, captions
   and chapters supported, no ads) · self-hosted MP4 on Vercel Blob (simplest privacy story,
   no adaptive streaming, bandwidth cost). Recommendation: **Mux or Vimeo** for the app; add
   YouTube public copies only if the public `/sugo` is approved.
2. **Who records?** The owner / Dóri with a screen recorder following these scripts, or
   scripted Playwright screen captures of the demo account with a voice-over added
   afterwards (repeatable when the UI changes — recommended), or an outside editor.
3. **Voice-over language.** Hungarian voice + Hungarian captions + English captions
   (recommended, one recording per video), or separate Hungarian and English recordings?
   Human voice or synthetic? Given the expat audience, should English be the *first*
   recording instead?
4. **Tax/legal sign-off before PR 1 merges — videos 3, 4, 7, 8, 9, 10 and 11.** These seven
   scripts contain compliance wording (tagged *ellenőrizendő*, with the Áfa tv. / Ptk.
   section each leans on): 3 NAV (demó/teszt is not real reporting; éles gated by
   `NAV_PRODUCTION_ENABLED` + own technical user), 4 nyugta (165–166. §), 7 sztornó, 8
   helyesbítő (170–171. §), 9 díjbekérő/előleg (59. §, 163. §), 10 előleg, 11 devizás
   (80. §). PR 1 must not merge until a human has signed off on all seven. Do you approve
   them as written, and the standing
   on-screen line "Ez használati útmutató, nem adótanácsadás."? Until then PR 1 is a pull
   request for sign-off, not an auto-merge.
5. **Public version.** Should the same content also be public at `/sugo` for SEO and
   prospects (live videos only, after a claims check)?
6. **Webshop-plugin video.** You named "bővítménybeállítás" first, but the plugin is not on
   `main`, so it is prepared and hidden. Confirm that is acceptable, and which rank it takes
   when the plugin ships.
7. **Barion.** The brief treated the Barion link as live; in code it is a gated stub. Confirm
   it stays hidden until the real adapter ships.
8. **Előlegszámla scope.** Should video 10 also cover the végszámla step? Only if that flow
   is confirmed in the shipped UI.
9. **Support fallback.** `EXPO_PUBLIC_SUPPORT_EMAIL` is unset, so the no-results state has
   no "write to us" link. Set a monitored address, or leave it out?
