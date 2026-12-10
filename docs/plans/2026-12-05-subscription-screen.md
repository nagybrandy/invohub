# Előfizetés (subscription) screens — design spec (2026-12-05)

Status: **design, ready to build**. No app code in this change.
Inputs: `docs/plans/2026-12-05-pricing-and-stripe.md` (branch `docs/queue-2026-12-05`),
the Stripe backend on local branch `feat/stripe-subscriptions`, `docs/brand.md`,
Dóri's settings boards on the Claude Design canvas.

Build on top of `feat/stripe-subscriptions` (it is not on `main` yet).

## 0. What the backend already does (read before building)

| Fact | Where | Consequence for the UI |
|---|---|---|
| Plans `free / alap / pro / uzlet`, net HUF prices, limits | `lib/billing/plans.ts` | The only source for prices and limits. Never retype a number in a component. |
| `BILLING_ENFORCEMENT_ENABLED` off = nothing is restricted | `lib/billing/entitlements.ts` | Show plan and usage, never block. |
| Grandfathering: `BILLING_GRANDFATHER_UNTIL` is an **account-creation cut-off**, not an end date. Unset = everyone is unlimited. | `entitlements.ts` `isGrandfathered` (not exported) | There is **no "beta ends on" date in the backend**. See open question 3. |
| `past_due` keeps the paid plan for `PAYMENT_GRACE_DAYS = 7` from `pastDueSince` | `entitlements.ts` | Grace end = `pastDueSince + 7 days`. |
| Cancel at period end: status stays `active`, `cancelAtPeriodEnd = true`, paid until `currentPeriodEnd` | `entitlements.ts`, `webhook.ts` | "Lemondva" state. |
| Storno and helyesbítő that reference an issued document are exempt and not counted | `lib/billing/enforce.ts`, `store.ts` | Say so wherever the limit is shown. |
| Month = Europe/Budapest calendar month, server timestamps | `lib/billing/month.ts` | "Resets on the 1st". |
| 402 `{ code: "planLimitReached", limit }` from every issue route | `lib/billing/errors.ts` | The composer must handle it (nothing in `components/` does today). |
| `POST /api/billing/checkout { plan, interval }` → `{ url }`; 409 `alreadySubscribed` when status is `active`/`trialing`; 503 `billingNotConfigured` | `app/api/billing/checkout+api.ts` | Existing subscribers change plan in the portal, not in Checkout. |
| `POST /api/billing/portal` → `{ url }`; 404 `noSubscription` without a Stripe customer | `app/api/billing/portal+api.ts` | No portal button for accounts that never paid. |
| Who may act: `canChangeBilling` = `canManageAccess(role)` = **owner + admin** | `lib/billing/route-helpers.ts` | Match it exactly. Accountant and viewer are read-only. |
| An accountant's POST to `/api/billing/*` is not on the write allow-list, so `requireSession` returns null → **401**, not 403 | `lib/workspaces/permissions.ts` | Hide the buttons by role; do not rely on the error. |
| `requireSession` points `session.user.id` at the selected billing account | `lib/api/session.ts` | The subscription belongs to the account, an admin manages the account's subscription. |
| Stripe receipt ≠ Hungarian invoice; `invoice.paid` only records a `pending` job | `lib/billing/subscription-invoice.ts` | Copy must not promise a számla yet (§6). |
| **There is no status endpoint and no AI-message counter.** | — | The builder adds `GET /api/billing/status` (§8). No AI meter until a counter exists. |

Backend gaps found while reading (all small, listed again in §8 and §10):

1. Return URLs point at `/` (`/?billing=success`, `/?billing=cancelled`, portal → `/`). They must land on the subscription page.
2. Checkout only blocks `active`/`trialing`. A `past_due` or `unpaid` account could start a second subscription. The UI sends those to the portal; the route should also refuse them.
3. The Stripe customer is created with `session.user.email`, which under a workspace scope is the **acting admin's** e-mail, not the account owner's.
4. `users` and `billingAccounts` limits exist in `plans.ts` but nothing enforces them.

## 1. Placement and entry points

**Route:** `/settings/subscription` → `app/(app)/settings/subscription.tsx`.
`/settings/billing` is already "Számlázási beállítások" (invoice defaults), so the
new page must not reuse the word *billing* in routes, nav keys or i18n keys. API
paths stay `/api/billing/*`.

**Settings nav:** new item `subscription`, label "Előfizetés" / "Subscription",
icon `CreditCard`, group `main`, placed after `access` and before `appearance`
in `SETTINGS_NAV_ITEMS`. Description (settings start list and search):
"Csomag, havi felhasználás, fizetés" / "Plan, monthly usage, payment".
Visible to every role (read-only for accountant and viewer).

**Entry points** (all link to `routes.settingsSubscription`):

| # | Where | When shown | What |
|---|---|---|---|
| E1 | Composer header, right side | enforcement on, plan has a document limit, usage ≥ 80% | Chip "12 / 15 bizonylat ebben a hónapban" + link "Csomagok". Amber at ≥ 80%, red at the limit. Whole thing is one 44px-high link. |
| E2 | Composer, above the bottom bar | enforcement on and limit reached, document type is not storno/helyesbítő | Warning banner + disabled "Kiállítás". "Mentés piszkozatként" stays enabled. |
| E3 | Composer, on a 402 `planLimitReached` response | always (race: another tab/user took the last slot) | Alert dialog. The draft is kept; nothing went to NAV. |
| E4 | Dashboard, usage card "Havi keret" | enforcement on **and** the effective plan has a document limit | Meter + link "Előfizetés megnyitása". Hidden for unlimited plans, for grandfathered accounts and while enforcement is off. |
| E5 | Invoice detail at the limit | enforcement on and limit reached | "Sztornó" and "Helyesbítő" stay enabled; "Másolat új számlaként" (and convert/duplicate) disabled with a one-line reason. |
| E6 | Upgrade nudge on the subscription page itself | usage ≥ 80% | The meter caption gains "Még N bizonylatot állíthatsz ki ebben a hónapban." and a secondary "Csomagok összehasonlítása" button. |

No nudge is ever a modal on page load, a toast, or a countdown. One quiet
surface per screen.

With **enforcement off**: E1–E5 render nothing. The usage meter exists only on
the subscription page.

## 2. Page structure

Top to bottom inside `SettingsPage`:

1. **One banner slot** (at most one banner, precedence in §3.3).
2. **Jelenlegi csomag** card — plan name, status chip, price line, one line of
   context (next charge / active until / grace ends), action column on the right.
3. **Felhasználás ebben a hónapban** card — the document meter (always), users
   and billing-account rows (when counts are available), reset note.
4. **Fizetés és bizonylatok** card — payment method note, Stripe receipt note,
   and later the Hungarian invoice list (§6).
5. **Csomagok** card (`id="plans"`) — monthly/yearly toggle, four plan columns,
   comparison table, footnotes. "Csomagok összehasonlítása" scrolls and focuses
   this section's heading.

## 3. States

### 3.1 Derived view state

`GET /api/billing/status` returns one `state` so the client never re-derives
entitlement rules:

| `state` | Condition (server) | Card | Chip | Context line | Actions (owner/admin) |
|---|---|---|---|---|---|
| `free` | no valid paid plan, not grandfathered | "Ingyenes", "0 Ft / hó" | Aktív (green) | limits summary | Csomagok összehasonlítása |
| `active` (monthly) | status `active`/`trialing`, not cancelling | plan name, "5 990 Ft + 27% ÁFA / hó" | Aktív | "Következő terhelés: {date}" | Előfizetés kezelése (portal) |
| `active` (yearly) | same, `interval = yearly` | "29 900 Ft + 27% ÁFA / év" | Aktív + Éves | "Megújul: {date}" | Előfizetés kezelése |
| `canceling` | `cancelAtPeriodEnd` and period end in the future | plan name, price | Lemondva (neutral) | "Aktív eddig: {date}. Több terhelés nem lesz." | Előfizetés folytatása / Előfizetés kezelése (both portal) |
| `pastDueGrace` | status `past_due`, within 7 days of `pastDueSince` | plan name, price | Fizetés sikertelen (amber) | "Türelmi idő vége: {graceEndsAt}" | Fizetési mód frissítése (portal, primary) |
| `pastDueExpired` | status `past_due`/`unpaid`, grace over | "Ingyenes" | {plan} felfüggesztve (red) | free limits summary | Fizetési mód frissítése (portal) |
| `grandfathered` | no valid paid plan and `isGrandfathered` | "Béta-hozzáférés", "Díjmentes" (or "Díjmentes {date}-ig") | Béta (blue) | see copy | Csomagok megtekintése |

A paid subscription always wins over grandfathering (same as `getPlan`).

### 3.2 Orthogonal flags

| Flag | Effect |
|---|---|
| `enforcement = false` | Never disable anything. Meter bar is neutral blue even past the limit, caption says the limit is informational. Neutral banner "A csomagkeretek egyelőre tájékoztató jellegűek" (only for `free`; a grandfathered account already has the beta card and gets no extra banner). |
| `configured = false` (no `STRIPE_SECRET_KEY`), or a plan/interval has no price id | Plan columns show a "Hamarosan" chip **instead of** a button. No "Előfizetés kezelése". Neutral banner "A fizetős csomagok hamarosan választhatók". No request is ever made that could return 503. |
| `canManage = false` (accountant, viewer) | No action buttons anywhere on the page; plan columns show no CTA. Neutral banner "Az előfizetést a fiók tulajdonosa vagy egy adminisztrátor kezeli". In the composer the limit banner has no upgrade button and names who can change the plan. |
| `limitReached = true` (enforcement on) | Warning banner on the page, red meter, entry points E2/E5. |
| `hasCustomer = false` | No portal button (the route would 404). |

**Day-one production state** (no keys, enforcement off, grandfather unset): beta
card, document count without a limit, plan table with "Hamarosan" chips, one
neutral banner "A fizetős csomagok hamarosan választhatók". Nothing is clickable
that could fail.

### 3.3 Banner precedence (one at a time)

1. Load error (`role="alert"`, "Újra").
2. Return from Stripe: `?billing=success` (processing → success) or `?billing=cancelled`.
3. `pastDueGrace` / `pastDueExpired` (`role="alert"`).
4. `canceling`.
5. `limitReached`.
6. Read-only role.
7. Not configured.
8. Enforcement off (state `free` only).

### 3.4 Loading and errors

- Loading: skeleton blocks for the three cards; the plan table renders at once
  from `PLANS` (static) with CTAs disabled until the status arrives.
- Status fetch failed: banner "Nem sikerült betölteni az előfizetés adatait" +
  "Újra". The plan table stays, without CTAs. Invoicing is not affected and the
  copy says so.
- Checkout/portal request failed or returned no `url`: inline error banner
  "Nem sikerült megnyitni a fizetési oldalt. Nem terheltünk semmit." + "Újra".
  409 `alreadySubscribed`: refetch status and open the portal instead.

## 4. Plan comparison

Four columns: Ingyenes, Alap, Pro, Üzlet. Prices are **net**, shown as
`2 990 Ft` with a second line `+ 27% ÁFA / hó · bruttó 3 797 Ft`. Gross is
computed (`Math.round(net * 1.27)`), never typed. Yearly view: `29 900 Ft`,
`+ 27% ÁFA / év · bruttó 37 973 Ft`, plus "Havi fizetéssel 35 880 Ft / év lenne."
The toggle label is "Éves · 10 hónap áráért" (a fact, not a slogan); verify it
in a test against `PLANS` (`yearly === monthly * 10`) and drop the suffix if a
price ever breaks that.

Rows shown (all backed by `plans.ts` or true for every plan today):

| Row | Ingyenes | Alap | Pro | Üzlet | Source |
|---|---|---|---|---|---|
| Számla, díjbekérő, előlegszámla, nyugta | 15 db / hó | Korlátlan | Korlátlan | Korlátlan | `limits.documentsPerMonth` |
| NAV Online Számla beküldés | Igen | Igen | Igen | Igen | always |
| Sztornó és helyesbítő | Mindig, a keret felett is | ← | ← | ← | always |
| Devizás számla MNB-árfolyammal | Igen | Igen | Igen | Igen | always |
| Felhasználók (a könyvelő ezen felül, ingyen) | 1 | 2 | 5 | Korlátlan | `limits.users` |
| Számlázófiókok (cégek) | 1 | 1 | 3 | 10 | `limits.billingAccounts` |
| Fejlesztői API | Nincs | Nincs | Igen | Igen | `limits.api` |
| Bankkivonat-párosítás | *Hamarosan* (one merged cell) | | | | feature status |
| AI-asszisztens | *Hamarosan* | | | | feature status |
| Webshop-kapcsolat | *Hamarosan* | | | | feature status |

"Igen" is a check icon **plus the word**, "Nincs" is the word in muted text —
never a bare ✓/– glyph.

Footnotes under the table, always visible:

- A könyvelői hozzáférés minden csomagban ingyenes, és nem számít bele a felhasználói keretbe.
- A sztornó és a helyesbítő mindig kiállítható, a havi keret elérése után is.
- A már kiállított bizonylatok csomagváltás vagy lemondás után is megmaradnak.
- A „Hamarosan” jelzésű funkciók még nem érhetők el, és egyik csomag árában sem szerepelnek. (only when at least one coming-soon row is rendered)

**Rows deliberately left out.** The pricing doc also lists saját logó/sablonok,
fizetési emlékeztetők, "InvoHub-jelzés" on PDFs/e-mails, tömeges feltöltés and
support tiers as plan differences. None of them is in `PlanLimits` and nothing
enforces them: today every account has them. Showing "–" for Ingyenes would be
false. They appear only once an entitlement backs them (open question 5).

### 4.1 One feature-status source

Create `lib/features/status.ts`:

```ts
export type FeatureStatus = "live" | "comingSoon" | "hidden";
export const FEATURE_STATUS = {
  developerApi: "live",
  bankMatching: "comingSoon",
  aiAssistant: "comingSoon",
  webshop: "comingSoon",
  subscriptionInvoice: "hidden", // Hungarian invoice for the subscription fee, tax-gated (§6)
} as const satisfies Record<string, FeatureStatus>;
```

Create `lib/billing/comparison.ts`: a pure `comparisonRows(plans, statuses)` that
returns row descriptors `{ key, kind: "values" | "comingSoon", cells? }`. Each
row may name a `feature`. Rules, enforced by unit tests:

- `live` → the row renders per-plan values from `PLANS`.
- `comingSoon` → the row renders its label and one "Hamarosan" chip. **No
  per-plan value is produced at all**, so a component cannot leak one.
- `hidden` → the row is not returned.

Nothing in `components/` or `app/` may compare against a feature name to decide
visibility; they render what `comparisonRows` returns. A feature flips to
`live` in the PR that passes its launch gate (and for tax/legal-gated features,
only with human sign-off). The same constant drives the AI usage meter (§5) and
the Hungarian-invoice section (§6); `marketing/` claims checks can import it too.

## 5. Usage meters

- **Bizonylatok** (always): `used / limit db`, progress bar, caption "Számla,
  díjbekérő, előlegszámla és nyugta együtt. A sztornó és a helyesbítő nem
  számít bele a keretbe, és mindig kiállítható." Unlimited: "42 db ebben a
  hónapban · nincs keret", no bar.
- Bar colour: blue `< 80%`, amber `≥ 80%`, red at the limit. The number and the
  caption carry the meaning; colour is secondary. Enforcement off: always blue.
- **Felhasználók**, **Számlázófiókok**: `used / limit`, same component. Ship
  them only if the counts come cheaply from the workspace service; otherwise
  leave them out of v1 (they are not enforced yet, gap 4).
- **AI-üzenetek**: rendered only when `FEATURE_STATUS.aiAssistant === "live"`
  **and** the status payload contains `usage.aiMessages`. No counter exists in
  the backend today, so this is not built now.
- Reset note: "A számláló minden hónap 1-jén nullázódik (budapesti idő szerint)."

## 6. The Hungarian invoice note

Stripe's receipt is not a Hungarian számla, and the flow that issues one is
tax- and legal-gated (`lib/billing/subscription-invoice.ts` only records a
pending job).

**Now** (`subscriptionInvoice: "hidden"`), in "Fizetés és bizonylatok", after a
successful payment and next to the checkout hand-off:

> A Stripe a fizetésről e-mailben nyugtát küld. Ez nem magyar számla.

Nothing else. No "hamarosan", no "számlát küldünk", no date.

**Later** (the flow is built, signed off, and the status is flipped to `live`):
the same card gains a list "Számlák az előfizetési díjról" — invoice number,
date, gross amount, "PDF letöltése" — and the note becomes:

> Minden sikeres fizetésről magyar számlát állítunk ki, amelyet e-mailben is
> megkapsz, és innen is letölthetsz. A Stripe nyugtája nem számla.

The buyer data on that invoice comes from Beállítások → Cégadatok; the card then
links there ("A számlán a Cégadatok szerinti név, cím és adószám szerepel.").
This later copy is drafted here only so the builder leaves the slot; it must
not be added to the locale files until the sign-off (CLAUDE.md: tax/legal copy).

Note for the owner: turning on live keys before that flow exists means taking
money without issuing a számla. The screen can ship; the keys should not.

## 7. Actions

| Action | Who | Mechanism |
|---|---|---|
| Choose a plan (no live subscription: `free`, `grandfathered`, ended) | owner, admin | `POST /api/billing/checkout { plan, interval }` → redirect to `url` |
| Change plan / interval, card, cancel, resume, past receipts (`active`, `canceling`, `pastDueGrace`, `pastDueExpired`) | owner, admin | `POST /api/billing/portal` → redirect to `url`. All plan-column buttons become "Csomag módosítása" (portal). |
| View plan and usage | every role | `GET /api/billing/status` |

- While a request is in flight the pressed button shows "Átirányítás a Stripe
  oldalára…", `aria-busy`, and every other CTA on the page is disabled.
- Web: `window.location.assign(url)` (same tab; Stripe returns to us).
  Native: `WebBrowser.openBrowserAsync(url)`; on dismissal refetch the status.
- Hand-off note under the plan table: "A fizetés a Stripe biztonságos oldalán
  történik. Sikeres fizetés után ide térsz vissza." + the receipt note.
- Buttons that leave the app carry the external-link icon and an accessible
  name suffix "(a Stripe oldalán nyílik meg)".

**Return URLs** (backend change, §8):

| From | URL | Page behaviour |
|---|---|---|
| Checkout success | `/settings/subscription?billing=success` | If the status is not yet paid (webhook lag): info banner "A fizetés feldolgozása folyamatban", poll the status every 2 s for up to 30 s. Then success banner "A {plan} csomag aktív". After 30 s without change keep the info banner and add "Frissítés". |
| Checkout cancel | `/settings/subscription?billing=cancelled` | Neutral banner "Nem történt fizetés". |
| Portal | `/settings/subscription?billing=portal` | Silent refetch, no banner; the state card shows what changed. |

After reading the parameter, strip it (`router.setParams({ billing: undefined })`)
so a refresh does not replay the banner. Banners are dismissible, and move focus
to themselves on arrival (`tabIndex={-1}`, `role="status"`).

## 8. Build split (Sonnet builder, TDD, one PR on top of `feat/stripe-subscriptions`)

Suggested order; each step starts with its failing test.

**A. Pure logic**

| File | What | Test |
|---|---|---|
| `lib/features/status.ts` | `FEATURE_STATUS` (§4.1) | `status.test.ts`: every value is a valid status |
| `lib/billing/comparison.ts` | `comparisonRows`, `grossOf(net)`, `planPriceLine` | `comparison.test.ts`: coming-soon rows carry no cells; hidden rows absent; values equal `PLANS`; gross = round(net × 1.27); yearly = 10 × monthly |
| `lib/billing/view.ts` | `deriveBillingView(account, row, { env, now, canManage, counts })` → the payload below | `view.test.ts`: every state in §3.1, grace boundary at exactly 7 days, cancel boundary at period end, enforcement off, grandfather unset/set/unparseable, `limitReached`, `configured` and per-price `purchasable` |
| `lib/billing/entitlements.ts` | export `isGrandfathered`; add optional `BILLING_GRANDFATHER_ENDS_AT` **only if the owner answers question 3** | extend `entitlements.test.ts` |

Status payload:

```ts
type BillingStatus = {
  configured: boolean;
  purchasable: Record<PaidPlanId, Record<BillingInterval, boolean>>;
  enforcement: boolean;
  canManage: boolean;
  hasCustomer: boolean;
  state: "free" | "active" | "canceling" | "pastDueGrace" | "pastDueExpired" | "grandfathered";
  plan: PlanId;               // effective plan (getPlan)
  subscribedPlan: PlanId | null;
  interval: BillingInterval | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  grandfatherEndsAt: string | null; // null until the backend has such a date
  usage: { documents: { used: number; limit: number | null };
           users?: { used: number; limit: number | null };
           billingAccounts?: { used: number; limit: number | null };
           aiMessages?: { used: number; limit: number | null } };
  periodResetsAt: string;     // budapestMonthRange().end
  limitReached: boolean;
};
```

**B. API**

| File | What | Test (`__tests__/api/billing.test.ts`, mock `@/db` and the store) |
|---|---|---|
| `app/api/billing/status+api.ts` | `GET`, `requireSession`, any role; never 503 — `configured: false` instead | 401 without session; payload per state; viewer gets `canManage: false`; works with no Stripe key |
| `app/api/billing/checkout+api.ts` | `success_url`/`cancel_url` → `/settings/subscription?billing=…`; also refuse `past_due`/`unpaid` with 409 `alreadySubscribed` | URL assertions; 409 for past_due |
| `app/api/billing/portal+api.ts` | `return_url` → `/settings/subscription?billing=portal` | URL assertion |

**C. Client**

| File | What | Test |
|---|---|---|
| `lib/navigation.ts` | `routes.settingsSubscription` | `lib/navigation.test.ts` |
| `lib/settings-navigation.ts` | nav item `subscription` | existing settings-nav tests + `settings-index`/`settings-layout` screen tests |
| `hooks/useBillingStatus.ts` | `apiFetch` GET, `refetch`, `poll({ until, everyMs, maxMs })` | `useBillingStatus.test.tsx` (mock `apiFetch`, fake timers) |
| `hooks/useBillingActions.ts` | `startCheckout(plan, interval)`, `openPortal()`, pending/error state, 409 → portal | `useBillingActions.test.tsx` |
| `components/billing/UsageMeter.tsx` | label, used/limit, bar, caption; `accessibilityRole="progressbar"` + `accessibilityValue` | render test: values, unlimited variant, tone thresholds |
| `components/billing/BillingBanner.tsx` | tone + title + body + actions, picks one by §3.3 | precedence test |
| `components/billing/CurrentPlanCard.tsx` | §3.1 table | one test per state |
| `components/billing/PlanComparison.tsx` | toggle, columns, table (≥ 768) / stacked cards (< 768), CTA rules of §3.2 and §7 | CTA matrix: free→checkout, active→portal, not configured→chip, read-only→none; coming-soon rows have no values |
| `components/billing/PlanLimitNotice.tsx` | composer banner (E2), with and without upgrade button | role variants; storno/modify types never render it |
| `components/billing/PlanLimitDialog.tsx` | 402 dialog (E3) | opens on `planLimitReached`, focus and buttons |
| `components/billing/UsageChip.tsx` | composer header chip (E1) | hidden < 80%, hidden when enforcement off |
| `app/(app)/settings/subscription.tsx` | the page (§2), return-URL handling (§7) | `__tests__/screens/settings/subscription.test.tsx`: day-one state, success polling, cancelled, read-only, load error |
| `components/invoices/composer/*` | wire E1–E3: disable issue at the limit for non-exempt types, keep draft save, handle 402 | extend `InvoiceComposer.test.tsx`, `useInvoiceComposer.test.tsx` |
| Dashboard + invoice detail | E4, E5 | extend `dashboard-layout.test.tsx`, `invoice-detail.test.tsx` |
| `app-pages.smoke.test.tsx` | add the new page | — |

Follow AGENTS.md: `className` only, no style arrays, `webDomProps` in any
`*.web.tsx`, Gluestack primitives, `SettingsPage`/`SettingsSection`/`SettingsNote`
from `components/settings/SettingsSheet`, no business logic in `components/ui/`.
The comparison table on web is a real `<table>` in `PlanComparison.web.tsx`
(`<caption>`, `<th scope>`); native uses the stacked-card layout at every width.

**D. i18n** — add to `lib/i18n/locales/hu.ts` and `en.ts` (run the `i18n-sync`
check). Keys under `subscription.*` plus `settingsPages.items.subscription.{title,description,lead}`.
Other UI languages fall back to English until their own pass.

### Copy (HU / EN)

| Key | HU | EN |
|---|---|---|
| `settingsPages.items.subscription.title` | Előfizetés | Subscription |
| `….description` | Csomag, havi felhasználás, fizetés | Plan, monthly usage, payment |
| `….lead` | A csomagod, a havi felhasználásod és a fizetés kezelése. | Your plan, this month's usage and payment. |
| `subscription.current.title` | Jelenlegi csomag | Current plan |
| `subscription.plans.free / alap / pro / uzlet` | Ingyenes / Alap / Pro / Üzlet | Free / Basic / Pro / Business |
| `subscription.plans.beta` | Béta-hozzáférés | Beta access |
| `subscription.chip.active` | Aktív | Active |
| `subscription.chip.yearly` | Éves | Yearly |
| `subscription.chip.canceled` | Lemondva | Canceled |
| `subscription.chip.pastDue` | Fizetés sikertelen | Payment failed |
| `subscription.chip.suspended` | {{plan}} felfüggesztve | {{plan}} suspended |
| `subscription.chip.beta` | Béta | Beta |
| `subscription.chip.soon` | Hamarosan | Coming soon |
| `subscription.price.monthly` | {{net}} + 27% ÁFA / hó | {{net}} + 27% VAT / month |
| `subscription.price.yearly` | {{net}} + 27% ÁFA / év | {{net}} + 27% VAT / year |
| `subscription.price.gross` | bruttó {{gross}} | {{gross}} incl. VAT |
| `subscription.price.free` | 0 Ft / hó | HUF 0 / month |
| `subscription.price.netNote` | Nettó árak, 27% ÁFA adódik hozzájuk. | Prices are net; 27% VAT is added. |
| `subscription.price.yearlyCompare` | Havi fizetéssel {{amount}} / év lenne. | Paying monthly would be {{amount}} / year. |
| `subscription.interval.monthly` | Havi | Monthly |
| `subscription.interval.yearly` | Éves · 10 hónap áráért | Yearly · pay for 10 months |
| `subscription.context.nextCharge` | Következő terhelés: {{date}} | Next charge: {{date}} |
| `subscription.context.renews` | Megújul: {{date}} | Renews: {{date}} |
| `subscription.context.activeUntil` | Aktív eddig: {{date}}. Több terhelés nem lesz. | Active until {{date}}. You will not be charged again. |
| `subscription.context.graceEnds` | Türelmi idő vége: {{date}} | Grace period ends: {{date}} |
| `subscription.context.freeLimits` | Havi {{docs}} bizonylat, {{users}} felhasználó, {{accounts}} számlázófiók. A NAV-beküldés minden csomag része. | {{docs}} documents a month, {{users}} user, {{accounts}} billing account. NAV submission is part of every plan. |
| `subscription.beta.body` | Béta-felhasználóként most korlát nélkül használod az InvoHubot. A béta-időszak végéről legalább 30 nappal előre értesítünk e-mailben. | As a beta user you currently use InvoHub without limits. We will e-mail you at least 30 days before the beta period ends. |
| `subscription.beta.priceUntil` | Díjmentes {{date}}-ig | Free until {{date}} |
| `subscription.beta.bodyUntil` | Ezután az Ingyenes csomag keretei érvényesek (havi {{docs}} bizonylat), hacsak addig nem választasz csomagot. A bizonylataid megmaradnak. | After that the Free plan limits apply ({{docs}} documents a month) unless you choose a plan. Your documents stay. |
| `subscription.action.compare` | Csomagok összehasonlítása | Compare plans |
| `subscription.action.viewPlans` | Csomagok megtekintése | View plans |
| `subscription.action.choose` | {{plan}} választása | Choose {{plan}} |
| `subscription.action.currentPlan` | Jelenlegi csomag | Current plan |
| `subscription.action.manage` | Előfizetés kezelése | Manage subscription |
| `subscription.action.changePlan` | Csomag módosítása | Change plan |
| `subscription.action.resume` | Előfizetés folytatása | Resume subscription |
| `subscription.action.updatePayment` | Fizetési mód frissítése | Update payment method |
| `subscription.action.redirecting` | Átirányítás a Stripe oldalára… | Redirecting to Stripe… |
| `subscription.action.external` | (a Stripe oldalán nyílik meg) | (opens on Stripe) |
| `subscription.action.retry` | Újra | Try again |
| `subscription.usage.title` | Felhasználás ebben a hónapban | Usage this month |
| `subscription.usage.documents` | Bizonylatok | Documents |
| `subscription.usage.documentsHint` | Számla, díjbekérő, előlegszámla és nyugta együtt. | Invoices, pro formas, advance invoices and receipts together. |
| `subscription.usage.stornoHint` | A sztornó és a helyesbítő nem számít bele a keretbe, és mindig kiállítható. | Cancellation and correction invoices do not count and can always be issued. |
| `subscription.usage.noLimit` | {{count}} db ebben a hónapban · nincs keret | {{count}} this month · no limit |
| `subscription.usage.remaining` | Még {{count}} bizonylatot állíthatsz ki ebben a hónapban. | You can issue {{count}} more documents this month. |
| `subscription.usage.users` / `usersHint` | Felhasználók / A könyvelő nem számít bele. | Users / Your accountant does not count. |
| `subscription.usage.accounts` | Számlázófiókok | Billing accounts |
| `subscription.usage.resets` | A számláló minden hónap 1-jén nullázódik (budapesti idő szerint). | The counter resets on the 1st of each month (Budapest time). |
| `subscription.usage.chip` | {{used}} / {{limit}} bizonylat ebben a hónapban | {{used}} / {{limit}} documents this month |
| `subscription.usage.cardTitle` / `open` | Havi keret / Előfizetés megnyitása | Monthly limit / Open subscription |
| `subscription.payment.title` | Fizetés és bizonylatok | Payment and receipts |
| `subscription.payment.none` | Nincs megadott fizetési mód. Fizetős csomag választásakor a kártyaadatokat a Stripe biztonságos fizetési oldalán adod meg, az InvoHub nem tárolja őket. | No payment method yet. When you choose a paid plan you enter your card on Stripe's secure payment page; InvoHub does not store it. |
| `subscription.payment.portal` | Kártyacsere, csomagváltás, lemondás és a korábbi fizetések a Stripe ügyfélportálján. | Card changes, plan changes, cancellation and past payments are in the Stripe customer portal. |
| `subscription.payment.receipt` | A Stripe a fizetésről e-mailben nyugtát küld. Ez nem magyar számla. | Stripe e-mails a receipt for each payment. It is not a Hungarian invoice. |
| `subscription.payment.handoff` | A fizetés a Stripe biztonságos oldalán történik. Sikeres fizetés után ide térsz vissza. | Payment happens on Stripe's secure page. You return here afterwards. |
| `subscription.table.title` / `feature` | Csomagok / Funkció | Plans / Feature |
| `subscription.table.documents` | Számla, díjbekérő, előlegszámla, nyugta | Invoices, pro formas, advance invoices, receipts |
| `subscription.table.perMonth` / `unlimited` | {{count}} db / hó / Korlátlan | {{count}} / month / Unlimited |
| `subscription.table.nav` | NAV Online Számla beküldés | NAV Online Számla submission |
| `subscription.table.storno` / `stornoValue` | Sztornó és helyesbítő / Mindig, a keret felett is | Cancellation and correction / Always, even over the limit |
| `subscription.table.currency` | Devizás számla MNB-árfolyammal | Foreign-currency invoices at the MNB rate |
| `subscription.table.users` | Felhasználók (a könyvelő ezen felül, ingyen) | Users (plus your accountant, free) |
| `subscription.table.accounts` | Számlázófiókok (cégek) | Billing accounts (companies) |
| `subscription.table.api` | Fejlesztői API | Developer API |
| `subscription.table.bankMatching` / `aiAssistant` / `webshop` | Bankkivonat-párosítás / AI-asszisztens / Webshop-kapcsolat | Bank statement matching / AI assistant / Webshop connection |
| `subscription.table.yes` / `no` | Igen / Nincs | Yes / Not included |
| `subscription.table.allPlans` | Minden csomagban | In every plan |
| `subscription.foot.accountant` | A könyvelői hozzáférés minden csomagban ingyenes, és nem számít bele a felhasználói keretbe. | Accountant access is free in every plan and does not count towards the user limit. |
| `subscription.foot.storno` | A sztornó és a helyesbítő mindig kiállítható, a havi keret elérése után is. | Cancellation and correction invoices can always be issued, even after the monthly limit. |
| `subscription.foot.kept` | A már kiállított bizonylatok csomagváltás vagy lemondás után is megmaradnak. | Documents you have issued stay after a plan change or cancellation. |
| `subscription.foot.soon` | A „Hamarosan” jelzésű funkciók még nem érhetők el, és egyik csomag árában sem szerepelnek. | Features marked "Coming soon" are not available yet and are not part of any plan's price. |
| `subscription.banner.success.title` / `body` | A {{plan}} csomag aktív / Köszönjük, a fizetés megérkezett. | The {{plan}} plan is active / Thank you, your payment arrived. |
| `subscription.banner.processing.title` / `body` | A fizetés feldolgozása folyamatban / Ez általában néhány másodperc. Az oldal magától frissül, nem kell újra fizetned. | Processing your payment / This usually takes a few seconds. The page updates by itself; do not pay again. |
| `subscription.banner.cancelled.title` / `body` | Nem történt fizetés / A fizetést megszakítottad, a csomagod nem változott. | No payment was made / You left the payment page; your plan is unchanged. |
| `subscription.banner.pastDue.title` / `body` | Az utolsó fizetés nem sikerült / A {{plan}} csomagod {{date}}-ig még aktív. Frissítsd a fizetési módot, különben a fiók ezután az Ingyenes csomag keretei szerint működik. | Your last payment failed / Your {{plan}} plan stays active until {{date}}. Update your payment method, otherwise the account moves to the Free plan limits. |
| `subscription.banner.pastDueExpired.title` / `body` | A fizetés nem sikerült, a fiók az Ingyenes csomag szerint működik / A bizonylataid megmaradtak. A {{plan}} csomag a fizetési mód frissítése és a sikeres terhelés után újra aktív. | Payment failed; the account runs on the Free plan / Your documents are kept. The {{plan}} plan is active again once the payment method is updated and the charge succeeds. |
| `subscription.banner.canceling.title` / `body` | Lemondtad az előfizetést / A {{plan}} csomag {{date}}-ig aktív marad, utána a fiók az Ingyenes csomagra vált. A bizonylataid megmaradnak. | You canceled the subscription / The {{plan}} plan stays active until {{date}}, then the account moves to Free. Your documents stay. |
| `subscription.banner.limit.title` | Elérted a havi {{limit}} bizonylatos keretet | You reached the monthly limit of {{limit}} documents |
| `subscription.banner.limit.body` | Új számlát, díjbekérőt vagy nyugtát {{date}}-től állíthatsz ki, vagy válts csomagot. Sztornót és helyesbítőt most is kiállíthatsz, a meglévő bizonylataid megmaradtak. | You can issue new invoices, pro formas or receipts from {{date}}, or change plan. Cancellation and correction invoices still work, and your existing documents are kept. |
| `subscription.banner.readOnly.title` / `body` | Az előfizetést a fiók tulajdonosa vagy egy adminisztrátor kezeli / Itt látod a csomagot és a felhasználást, de módosítani nem tudod. | The account owner or an administrator manages the subscription / You can see the plan and usage here but cannot change them. |
| `subscription.banner.notConfigured.title` / `body` | A fizetős csomagok hamarosan választhatók / Addig nincs teendőd, a jelenlegi hozzáférésed változatlan. | Paid plans will be available soon / Nothing to do until then; your current access is unchanged. |
| `subscription.banner.notEnforced.title` / `body` | A csomagkeretek egyelőre tájékoztató jellegűek / Most nem korlátozzuk a bizonylatok számát. A keretek bevezetéséről előre értesítünk. | Plan limits are informational for now / We do not limit the number of documents yet. We will tell you before limits start. |
| `subscription.usage.overNotEnforced` | Túllépted a {{limit}}-ös keretet, de most ettől függetlenül kiállíthatsz új bizonylatot. | You are over the limit of {{limit}}, but you can still issue documents for now. |
| `subscription.banner.loadError.title` / `body` | Nem sikerült betölteni az előfizetés adatait / A számlázást ez nem érinti. Próbáld újra. | Could not load the subscription / Invoicing is not affected. Try again. |
| `subscription.banner.checkoutError.title` / `body` | Nem sikerült megnyitni a fizetési oldalt / Nem terheltünk semmit. Próbáld újra egy perc múlva. | Could not open the payment page / Nothing was charged. Try again in a minute. |
| `subscription.composer.limit.body` | Ez a számla piszkozatként megmarad. Kiállítani {{date}}-től tudod, vagy csomagváltás után azonnal. Sztornót és helyesbítőt most is kiállíthatsz. | This invoice stays as a draft. You can issue it from {{date}}, or right after changing plan. Cancellation and correction invoices still work. |
| `subscription.composer.limit.titleAccount` / `bodyReadOnly` | A fiók elérte a havi {{limit}} bizonylatos keretet / Ez a számla piszkozatként megmarad. Csomagot a fiók tulajdonosa vagy egy adminisztrátor tud váltani. Sztornót és helyesbítőt most is kiállíthatsz. | The account reached the monthly limit of {{limit}} documents / This invoice stays as a draft. The account owner or an administrator can change the plan. Cancellation and correction invoices still work. |
| `subscription.composer.issueDisabled` | A kiállítás a havi keret miatt most nem érhető el. | Issuing is unavailable because of the monthly limit. |
| `subscription.composer.dialog.title` / `body` | A számlát nem állítottuk ki / Közben a fiók elérte a havi {{limit}} bizonylatos keretet. A számlát piszkozatként elmentettük, NAV-beküldés nem történt. | The invoice was not issued / The account reached the monthly limit of {{limit}} documents in the meantime. The invoice is saved as a draft; nothing was sent to NAV. |
| `subscription.composer.dialog.back` | Vissza a piszkozathoz | Back to the draft |
| `subscription.detail.limitNote` | A havi keret betelt, ezért új számla most nem készíthető. Sztornót és helyesbítőt a keret felett is kiállíthatsz. | The monthly limit is reached, so new invoices cannot be created now. Cancellation and correction invoices can still be issued. |

Hungarian date suffixes ("-ig", "-től", "-jén") depend on the date: format the
whole phrase with a helper (`formatHuDateWithSuffix`) or reword to
"eddig: {{date}}" where a suffix would be wrong. Do not concatenate. The dialog
claim "piszkozatként elmentettük" must be true: the composer saves the draft
before showing the dialog, or the sentence changes to "A piszkozatod megmaradt."

Tone rules: sentence case, informal "te", no exclamation marks, no
"csak / mindössze / akár / prémium / korlátlan szabadság". "Korlátlan" is used
only as a limit value.

## 9. Accessibility and 375 px

- Every interactive target ≥ 44 × 44 px (toggle options, chip link, banner
  buttons, back button).
- Contrast: body `#212325` and muted `#5B5D61` on white/`#F6F6F8`; banner text
  uses the dark tone of its family on the tinted fill (all ≥ 4.5:1). Primary
  button white on `#3F6BC4`.
- Colour never carries meaning alone: every chip has a word, every banner an
  icon and a title, the meter always shows `used / limit` as text.
- Meter: `progressbar` role with `aria-valuenow/min/max` and
  `aria-valuetext="8 / 15"`; unlimited variant has no progressbar.
- Interval toggle is a radio group in a `fieldset` with a visually hidden
  legend; arrow keys move between options.
- Table: `<caption>` (visually hidden), `<th scope="col">`, `<th scope="row">`;
  coming-soon rows use one `colspan=4` cell.
- Disabled "Kiállítás": `aria-disabled` + `aria-describedby` pointing at the
  visible reason; the reason is not tooltip-only.
- Banners that report a failure or a block use `role="alert"`; the rest
  `role="status"`. The return banner receives focus once.
- 402 dialog: `alertdialog`, labelled and described, focus trapped, Esc and
  "Vissza a piszkozathoz" close it and return focus to "Kiállítás".
- Focus ring: 2 px `#3F6BC4`, offset 2 px (existing convention).
- **375 px:** single column, 12 px side padding. Action buttons are full
  width and stack under the plan text. The comparison table is replaced by
  stacked plan cards (each lists its own limits), then "Minden csomagban" and
  "Hamarosan" cards — no horizontal scrolling. The toggle spans the full
  width. Long Hungarian labels ("Csomagok összehasonlítása", "Fizetési mód
  frissítése") must wrap inside buttons, never truncate. In the composer the
  limit banner sits in the scroll area above the sticky bottom bar; the bottom
  bar stacks "Kiállítás" (disabled) over "Mentés piszkozatként".
- RTL UI languages (planned): no mirrored layout needed beyond text alignment;
  the meter fills from the inline start.

## 10. Open questions for the owner

1. **Prices and VAT display.** Are 2 990 / 5 990 / 11 990 Ft net final? Will
   Stripe prices be tax-exclusive with a 27% tax rate, so that the gross we
   print equals what Stripe charges? Until confirmed the "bruttó" line can be
   hidden with one flag.
2. **Show prices before the ÁSZF/tax sign-off?** Default in this spec: the plan
   table with prices is visible with "Hamarosan" chips while Stripe is not
   configured. Alternative: hide the whole "Csomagok" card until then.
3. **Beta end date.** The backend has only an account-creation cut-off. Do you
   want a real end date (`BILLING_GRANDFATHER_ENDS_AT`, 6 months per the
   pricing doc, 30 days' notice)? Until it exists the beta card shows the
   no-date copy.
4. **Hungarian invoice for the fee.** Which company issues it, from which
   InvoHub account, and should Stripe Checkout collect the buyer's tax number
   or do we use Cégadatok? (Tax and legal sign-off; blocks live keys.)
5. **Unenforced plan differences.** Saját logó/sablonok, emlékeztetők,
   "InvoHub-jelzés" on free PDFs/e-mails, tömeges feltöltés, support tiers:
   build entitlements for them, or drop them from the offer? They are not in
   the table until decided.
6. **Users and billing-account limits** are in `plans.ts` but not enforced.
   Enforce (and how are existing over-limit beta accounts treated), or show as
   informational?
7. **Who may act.** The backend allows owner **and** admin. Keep, or owner
   only for cancellation?
8. **Stripe customer e-mail.** Receipts currently go to whoever started
   checkout (possibly an admin). Should they go to the account owner?
9. **iOS/Android apps.** App-store rules restrict selling digital
   subscriptions through an external checkout. Hide purchase buttons in the
   native apps ("Az előfizetést a weben kezelheted") until this is cleared?
10. **Dunning e-mails.** Does Stripe send the failed-payment e-mails, or do we?
    The in-app banner is the only notice specified here.

## 11. Boards (Claude Design canvas)

Canvas artifact `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row titled
"Beállítások › Előfizetés — csomagok, felhasználás, Stripe-fizetés", at
y = 29 860 (title note at y = 29 620). The builder cannot open the canvas; the
descriptions below are complete.

**Shared tokens (Dóri's settings boards):** page `#F6F6F8`; text `#212325`;
muted `#5B5D61`; card white, border `1px #E6E8EC`, radius 12, padding 20;
control border `#C9CDD4`, radius 8; primary button `#3F6BC4` with white text,
secondary white with `#C9CDD4` border, disabled `#EEF0F4` fill with muted text;
buttons 44 px high, 14 px/600; app sidebar navy `#131F4A` (240 px), active item
`rgba(100,149,237,0.28)`; settings sub-nav 220 px, active item `#E4EAF7`;
headings Stack Sans Notch 700 (H1 26, plan name 28, price 22), body Stack Sans
Text 13–14. Tinted tones (fill / text): info `#EAF1FE`/`#131F4A`, success
`#E3F4E8`/`#0F5A2B`, warning `#FFF1D6`/`#6B4300`, neutral `#EEF0F4`/`#3F4246`,
error `#FCE8E6`/`#8C1D18`. Chips are 12 px/700 pills in those tones. Banners are
radius-12 tinted boxes: icon, bold 14 px title, 13 px body, buttons below.
Meter: label left, `used / limit` right, 8 px rounded track `#E6E8EC`, fill
blue `#3F6BC4` / amber `#8A5200` (≥ 80%) / red `#B3261E` (at limit), caption
below.

### SubscriptionDesktop (1440 × 1620, x 0)

App sidebar (Beállítások active), breadcrumb "Beállítások › Előfizetés", H1
"Előfizetés", lead line. Settings sub-nav on the left with "Előfizetés" active
between "Hozzáférések" and "Megjelenés"; "API kulcsok" below a divider.
Content column, three cards for the **Ingyenes** state with enforcement on:

1. *Jelenlegi csomag* + green "Aktív" chip; "Ingyenes" (28 px); "0 Ft / hó";
   muted limits line; on the right one primary button "Csomagok összehasonlítása".
2. *Felhasználás ebben a hónapban*: "Bizonylatok 8 / 15 db" with a blue bar at
   53% and the two-sentence caption (what counts; storno/helyesbítő exempt);
   below, two half-width meters "Felhasználók 1 / 1" (caption: könyvelő nem
   számít bele) and "Számlázófiókok 1 / 1"; then the reset note.
3. *Fizetés és bizonylatok*: "Nincs megadott fizetési mód…" and the Stripe
   receipt note.

Under a divider, a 2 × 2 grid of labelled variants: **fizetős, havi** (Pro,
"5 990 Ft + 27% ÁFA / hó", "Következő terhelés: 2027. január 4.", secondary
button "Előfizetés kezelése" with external icon, portal note); **fizetős, éves**
(Alap, chips "Aktív" + "Éves", "29 900 Ft + 27% ÁFA / év", "Megújul: …");
**felhasználás fizetős csomagnál** ("42 db ebben a hónapban · nincs keret", no
bar, users 3 / 5, accounts 2 / 3); **közel a kerethez** (13 / 15, amber bar,
"Még 2 bizonylatot állíthatsz ki…", secondary "Csomagok összehasonlítása").

### SubscriptionPlans (1440 × 1500, x 1520)

Same shell. One large card "Csomagok": title with "Nettó árak, 27% ÁFA adódik
hozzájuk." on the left; on the right the segmented radio toggle "Havi" (selected,
`#E4EAF7`) / "Éves · 10 hónap áráért". Below, a 5-column grid (208 px label
column + four equal columns). Row one is four plan boxes: name (15 px), price
(22 px), two muted lines "+ 27% ÁFA / hó" and "bruttó 3 797 Ft" (Ingyenes:
"nincs havidíj"), full-width button. Ingyenes has a 2 px `#3F6BC4` border and a
disabled "Jelenlegi csomag" button; Alap and Üzlet have secondary "… választása";
Pro has the primary button (the only filled one). Then the comparison table
aligned to the same columns: the seven value rows of §4, each separated by a
1 px line, followed by three muted-label rows with a single neutral "Hamarosan"
chip spanning the four plan columns. Then the four footnotes as a list.

Below the card, a 2 × 2 grid of specimens: **after pressing a plan button**
(disabled full-width "Átirányítás a Stripe oldalára…" + hand-off and receipt
notes); **yearly column** (Pro, "59 900 Ft", "+ 27% ÁFA / év · bruttó 76 073 Ft",
"Havi fizetéssel 71 880 Ft / év lenne."); **already subscribed** (explanation +
secondary "Csomag módosítása" with external icon — every plan button becomes
this); **checkout could not open** (red banner, "Újra").

### SubscriptionStates (1440 × 2360, x 3040)

No app shell: H1 "Előfizetés — állapotok", one explanatory line, then a
two-column grid of 14 numbered specimens, each a label plus the banner and/or
"Jelenlegi csomag" card for that state:

1. Success banner (green): "A Pro csomag aktív" + receipt note.
2. Processing banner (blue info): "A fizetés feldolgozása folyamatban".
3. Cancelled checkout (neutral): "Nem történt fizetés".
4. Load error (red, "Újra").
5. past_due grace: amber banner with primary "Fizetési mód frissítése"; card Pro
   with amber chip "Fizetés sikertelen", "Türelmi idő vége: 2026. december 12.".
6. Grace expired: red banner; card "Ingyenes" with red chip "Pro felfüggesztve".
7. Canceled: info banner with secondary "Előfizetés folytatása"; card Pro with
   neutral chip "Lemondva", "Aktív eddig: 2027. január 4. Több terhelés nem lesz."
8. Limit reached on the page: amber banner + red meter 15 / 15.
9. Beta, no end date: card "Béta-hozzáférés", blue chip "Béta", "Díjmentes",
   30-day-notice sentence, secondary "Csomagok megtekintése"; meter without limit.
10. Beta with end date: "Díjmentes 2027. június 5-ig" + what happens after.
11. Enforcement off: neutral banner "A csomagkeretek egyelőre tájékoztató
    jellegűek"; meter 18 / 15 with the "túllépted, de kiállíthatsz" caption.
12. Stripe not configured: neutral banner "A fizetős csomagok hamarosan
    választhatók"; a plan row showing name, price and a "Hamarosan" chip where
    the button would be; note that no manage button exists either.
13. Read-only role: neutral banner; card Pro with no action column.
14. No Stripe customer: dashed note — no "Előfizetés kezelése" for free/beta.

### SubscriptionLimitReached (1440 × 1500, x 4560)

App shell with "Számlák" active, H1 "Betelt havi keret — belépési pontok", a
two-column grid of six labelled specimens. A–C use a simplified composer card
(header "Új számla", two field boxes, one line item, bottom bar):

- **A. 12 / 15:** amber chip "12 / 15 bizonylat ebben a hónapban" + link
  "Csomagok" in the composer header; bottom bar normal (secondary "Mentés
  piszkozatként", primary "Kiállítás").
- **B. Limit reached:** red chip 15 / 15; inside the bottom bar area an amber
  alert banner (title, the draft/when/storno body, primary "Csomagok
  összehasonlítása"); under it "Mentés piszkozatként" enabled and "Kiállítás"
  disabled with a lock icon; a right-aligned 12 px reason line below.
- **C. Accountant:** same, but the banner title is "A fiók elérte…", the body
  names owner/admin, and there is no upgrade button.
- **D. 402 dialog** on a dimmed backdrop: "A számlát nem állítottuk ki", body,
  storno sentence, buttons "Vissza a piszkozathoz" (secondary) and "Csomagok
  összehasonlítása" (primary).
- **E. Dashboard card** (max 360 px): "Havi keret", meter 8 / 15, link
  "Előfizetés megnyitása".
- **F. Invoice detail at the limit:** invoice number + "Kiállítva" chip;
  "Sztornó" and "Helyesbítő" enabled, "Másolat új számlaként" disabled with a
  lock; one-line note.

### SubscriptionMobile (1205 × 1640, x 6080)

Three 375 px phone frames (radius 28, header with 44 px back button and title),
40 px apart, each with a label above:

1. **Előfizetés:** the three cards stacked; full-width primary "Csomagok
   összehasonlítása" inside the plan card; three meters stacked in the usage
   card; payment card with the two notes.
2. **Csomagok:** full-width Havi/Éves toggle, net/VAT note, four stacked plan
   cards (name left, price right, VAT line right-aligned, 2–3 bullet limits,
   full-width button; Ingyenes outlined and disabled "Jelenlegi csomag", Pro
   primary), then a card "Minden csomagban" (NAV, storno/helyesbítő, deviza,
   ingyenes könyvelői hozzáférés) and a card "Hamarosan" with three rows, each
   label + chip.
3. **Új számla at the limit:** red usage chip, a compact invoice summary card,
   the amber limit banner with a full-width primary button; two further
   specimens under labels (past-due banner with full-width "Fizetési mód
   frissítése"; not-configured banner); sticky footer with disabled "Kiállítás"
   over secondary "Mentés piszkozatként".
