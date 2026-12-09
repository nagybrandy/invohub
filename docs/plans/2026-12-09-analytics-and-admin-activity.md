# Analytics and admin activity view

Date: 2026-12-09. Status: **approved by the owner 2026-12-09** (decisions in section 9); built in slices.
Every slice that changes the privacy notice is `[NEEDS SIGN-OFF: privacy]`.

## 0. Why

Owner, 2026-12-09: "tegyél bele analitikát az oldalba hogy mindent tudjunk
figyelni meg a felhasználók összes actionjét kb egy adminfiókból, ezt jól meg
kell tervezni."

So: (1) product numbers (visits, signups, activation, what people use), and
(2) from an admin account, a per-user timeline of what each user did.

## 1. What exists today (checked in the repo)

| Thing | Where | Notes |
|---|---|---|
| No analytics SDK | — | No PostHog / Vercel Analytics / GA / Sentry in code or `package.json`. |
| Cookie banner | `components/marketing/CookieConsent.tsx`, `lib/cookie-consent.ts` | Marketing site only. Has `analytics` and `marketing` toggles, default off, stored on device. Nothing reads them yet. |
| Privacy + cookie notice | `lib/legal-content.ts` (PR 191, effective 2026-12-09) | Says verbatim: *"A Szolgáltató analitikai vagy marketingkövetőt nem használ"* and *"Új követő bevezetése előtt ezt a tájékoztatót … frissítjük."* **Any analytics needs a notice update first.** |
| Admin role | `lib/user-roles.ts` (`user.role = "admin"`), `requireAdminAccess()` in `lib/api/permissions.ts` | Admin panel `app/(app)/admin/` with user list + counts (`lib/admin/service.ts`). Separate from the workspace role `admin` in `workspace_member`. |
| Existing audit tables | `assistant_action`, `bank_match_event`, `partner_search_audit` (90-day purge), `stripe_event`, NAV submission audit | Domain audits. Reused as sources, not duplicated. `assistant_action.input/result` hold invoice content: **never shown in the admin activity view.** |
| AI consent pattern | `user.ai_consent_at`, `lib/assistant/consent.ts` | Template for an optional per-user flag if we ever need consent. |
| Monitoring | `lib/monitoring/report-error.ts`, `cron-alert.ts` | Errors only; PII scrubbing pattern (e-mails redacted) to copy. |

## 2. Recommendation in one paragraph

Store events **in our own Postgres** (one new `app_event` table, server-side
writes), build the dashboard **inside the existing admin panel**, keep
**invoice content and personal data out of event properties** by a typed
whitelist, keep raw events **12 months** and daily aggregates without user ids
indefinitely. For marketing-site page views, use **cookieless, first-party
counting** into the same table with no visitor id. No new processor, no third
country transfer, no cookie banner change for the app. The privacy notice
must be updated (legal sign-off) before the first event is written.
PostHog EU stays an option for later (section 4).

## 3. What we track

### 3.1 Server-side action events (the core; covers web and the mobile app)

Written in the API route / service after the action **succeeded**, so they are
truthful and cannot be faked or blocked by an ad blocker. One helper:

```ts
// lib/analytics/track.ts
track(name: EventName, ctx: { userId; accountId?; platform? }, props?: PropsOf<EventName>)
```

Never throws, never awaits on the hot path beyond one insert, swallowed errors
go to `reportError`. `EventName` is a closed union; each event has a zod schema
for its props, so free text cannot slip in.

| Area | Events | Allowed props (examples) |
|---|---|---|
| Auth | `signup`, `login`, `logout`, `password_reset_requested`, `account_closed` | `signupRole`, `method` |
| Onboarding | `company_profile_completed`, `nav_credentials_saved` (test/prod flag only) | `navEnv` |
| Invoices | `invoice_draft_created`, `invoice_issued`, `invoice_storno`, `invoice_corrected`, `invoice_pdf_downloaded`, `invoice_emailed` | `type` (normal/díjbekérő/storno), `vatCase` (e.g. AAM/FAD), `currencyIsHuf`, `lineCount`, `source` (composer/assistant/recurring/api/webshop) |
| NAV | `nav_submission_ok`, `nav_submission_error` | `env`, `errorCode` (NAV code only) |
| Receipts | `receipt_issued`, `receipt_reported` | `count` |
| Partners/products | `partner_created`, `partner_search`, `product_created` | `viaTaxNumberLookup` |
| Bank | `bank_import`, `bank_match_confirmed`, `bank_match_rejected` | `format` (csv/camt), `rowCount`, `auto` |
| Recurring | `recurring_created`, `recurring_run` | `outcome` |
| Assistant | `assistant_message`, `assistant_tool_call`, `assistant_dictation` | `tool`, `level`, `outcome` (no prompt text) |
| Billing | `checkout_started`, `subscription_started`, `subscription_canceled`, `payment_failed` (from Stripe webhook) | `plan`, `interval` |
| Settings | `ai_consent_given`, `api_key_created`, `workspace_invite_sent` | — |

**Never in props:** amounts, invoice numbers, partner / buyer names, tax
numbers, e-mails, addresses, bank account numbers, line item text, prompts,
file names, IPs. A test fails if any schema accepts a string prop that is not
an enum.

Entity ids (e.g. invoice id) are stored in a separate nullable `entity_id`
column so support can locate a row, but the admin UI shows them only as an
opaque id, not as a link into the user's invoice.

### 3.2 Screen / page views

- **App (logged in, web + Expo):** one `screen_view` event per route change,
  sent from the existing router layout to `POST /api/analytics/screen`
  (session required). Props: route pattern (`/invoices/[id]`, never the
  filled URL), `platform`. Batched, at most one per route per 2 s.
- **Marketing site (anonymous):** `page_view` with path pattern, referrer
  domain only, UTM source/medium/campaign, `platform`, coarse device class.
  **No cookie, no localStorage, no visitor id, no IP stored.** Unique-visitor
  counts are therefore not available, only views and sources. That is the
  price of needing no consent banner (section 6).

### 3.3 Funnels (computed by SQL from events, no extra tracking)

1. Activation: `signup` → `company_profile_completed` → `invoice_draft_created` → `invoice_issued` → `nav_submission_ok`.
2. Monetisation: `checkout_started` → `subscription_started` (relevant after beta ends 2027-06-30).
3. Assistant adoption: `ai_consent_given` → first `assistant_message` → first assistant-sourced `invoice_issued`.
4. Marketing: `page_view` (landing, by UTM) → `signup` — only aggregate, since anonymous views carry no id.

## 4. Where events live: options

| | **A. Own Postgres (recommended)** | B. Vercel Web Analytics | C. PostHog EU Cloud |
|---|---|---|---|
| Covers | All of 3.1–3.3 | Page views only; custom events only on Pro (2 props each) | Everything + session replay, heatmaps |
| Cost | ~0 at our volume (Neon storage; est. < 1 M rows / yr) | Hobby: 50k events/mo, no custom events; Pro: $0.03 / 1k events | 1 M events / mo free, then usage-based |
| Data location | Same Neon DB as invoices; no new processor | Vercel (already our processor) | PostHog EU (Frankfurt); new processor, DPA, notice update |
| Per-user admin timeline | Yes, joins with `user` directly | No | Yes, but in a second admin tool |
| Consent | No cookies → no banner for app events (legit. interest, see 6) | Cookieless | Default SDK sets cookies/localStorage → needs consent or cookieless config; session replay on invoice screens is a no-go |
| Effort | Medium (table, helper, ~25 call sites, dashboard) | Small | Small to wire, then masking work |

Sources: [Vercel Web Analytics pricing](https://vercel.com/docs/analytics/limits-and-pricing), [PostHog pricing](https://posthog.com/pricing) (checked 2026-12-09).

**Why A:** the owner wants per-user actions inside our own admin account;
the data already sits in our DB; it adds no processor and no transfer; and it
is the only option that cannot leak invoice screens. B can be added later for
Core Web Vitals; C if we ever want replay, with full masking.

## 5. Schema (additive only)

```ts
// db/schema.ts
export const appEvent = pgTable("app_event", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  userId: text("user_id"),            // null for anonymous page views; no FK (survives closure as null)
  accountId: text("account_id"),      // billing/workspace account when relevant
  actorId: text("actor_id"),          // who acted (workspace member / admin), if not the user
  entityId: text("entity_id"),
  platform: text("platform"),         // web | ios | android | server | cron | api
  props: jsonb("props"),              // validated whitelist only
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("app_event_name_created_idx").on(t.name, t.createdAt),
  index("app_event_user_created_idx").on(t.userId, t.createdAt),
]);

export const appEventDaily = pgTable("app_event_daily", {   // aggregates, no user id
  day: date("day").notNull(),
  name: text("name").notNull(),
  dims: jsonb("dims").notNull().default({}),               // e.g. { platform, plan }
  count: integer("count").notNull(),
}, (t) => [uniqueIndex("app_event_daily_uq").on(t.day, t.name, t.dims)]);
```

Migration via `drizzle-kit generate` only; `db:push` stays the owner's / Ship's job.

## 6. GDPR and consent

- **Role:** for app-usage events InvoHub is **controller** (our own product
  analytics), not processor of the user's invoice data. That is why invoice
  content stays out.
- **Legal basis:** legitimate interest (GDPR 6(1)(f)): running, securing and
  improving the service, support. Needs a short LIA note in `docs/legal/` and a
  right to object (GDPR 21). Owner decision: **no Settings toggle**. The
  legal minimum is that the notice names the right and a channel: objection
  by e-mail, after which an admin sets `user.analytics_opt_out_at`; `track()`
  then writes only user-less counts. Users are B2B sole proprietors; the data
  is low-risk.
- **Cookie banner / ePrivacy (Eht. 155. § (4)):** consent is needed only for
  storing/reading info on the device that is not strictly necessary. Server
  events use no device storage, and the app screen views reuse the existing
  session cookie, which is strictly necessary. Anonymous marketing page views
  use no storage at all. **So no new consent banner is needed** as long as we
  stay cookieless. The existing banner's `analytics` toggle stays reserved for
  a future third-party tool (option C), which would need it.
- **Privacy notice update (required before go-live):** new section "Használati
  statisztika és tevékenységnapló": what, purpose, legal basis, 12-month
  retention, aggregates, objection by e-mail; cookie notice sentence "analitikai
  követőt nem használ" changes to "harmadik féltől származó analitikai követőt
  nem használ; saját, süti nélküli látogatásszámlálást végzünk". → `[NEEDS SIGN-OFF: privacy]`.
- **Retention:** raw `app_event` 12 months (365 days), purged by a daily cron (same
  pattern as `partner_search_audit`); `app_event_daily` kept indefinitely (no
  user id). On account closure: `user_id` set to null for that user's events.
- **Data subject access:** the existing admin export (`/api/admin/users/[id]/export`)
  includes the user's events.
- **App Store:** the iOS privacy label must declare "Product Interaction —
  linked to user, used for analytics, not tracking". No ATT prompt needed (no
  cross-app tracking).

## 7. Admin dashboard and access control

**Who is admin:** only `user.role = "admin"` (platform role), set by
`promoteUserToAdmin` / directly in DB, never self-service. Workspace-level
`admin` members get **nothing** from this.

**Hardening (in slice 2):**
1. All new routes under `app/api/admin/analytics/*` use `requireSession` +
   `requireAdminAccess`; tests for 401/403.
2. Every admin view of a single user's timeline writes an `admin_viewed_user_activity`
   event (who looked at whom, when). Admins see this log too.
3. **2FA is mandatory for admins** (owner decision): Better Auth `twoFactor`
   plugin with e-mail OTP; the code goes to the admin's own login e-mail.
   `requireAdminAccess` additionally requires a session that passed 2FA.
   The two admin accounts are the owner's; their addresses live in an env
   var / the DB, not in the repo.

**Screens (in `app/(app)/admin/`, desktop-first, mobile readable):**
1. **Áttekintés:** KPI tiles (active users 1/7/30 days, signups, invoices
   issued, NAV error rate, assistant usage, paying accounts), 30-day trend lines.
2. **Tölcsérek:** the funnels from 3.3 with step conversion, filter by
   signup week / role / platform.
3. **Funkcióhasználat:** events by name, by platform, by source (composer vs
   assistant vs recurring vs API).
4. **Felhasználó tevékenysége:** from the existing user list → a timeline of
   that user's events (name, time, platform, whitelisted props). No invoice
   content, no amounts.
5. **Látogatottság:** marketing page views by page and UTM source.

All numbers come from SQL over `app_event` / `app_event_daily`; no charting
library beyond what we already have unless needed (decide in slice 2).

## 8. Slices (1 slice = 1 branch = 1 PR, TDD)

| # | Slice | Gate |
|---|---|---|
| 1 | `app_event` + `app_event_daily` schema/migration, `lib/analytics/track.ts` with zod whitelist + PII test, purge + aggregate cron, account-closure nulling, opt-out flag. No call sites yet. | db:push before deploy |
| 2 | Call sites for 3.1 (auth, invoices, NAV, receipts, bank, assistant, billing webhook). | — |
| 3 | Privacy + cookie notice update (objection by e-mail, Vercel Speed Insights). **Must merge before or with slice 2's deploy.** | `[NEEDS SIGN-OFF: privacy]` |
| 4 | Admin 2FA (e-mail OTP), then admin dashboard (screens 1, 3, 4) + admin access log. | — |
| 5 | Screen views (app) + cookieless page views (marketing) + funnels/visits screens + Vercel Speed Insights (Pro, cookieless). | — |

Estimated effort: slices 1–4 are the useful core; 5 is nice-to-have.

## 9. Owner decisions (2026-12-09)

1. Storage: own Postgres (recommendation; not contested).
2. Per-user timeline: **yes**.
3. Raw retention: **12 months**.
4. Opt-out: **no toggle**; right to object by e-mail (legal minimum).
5. Admin 2FA: **mandatory**, code by e-mail.
6. Admins: the owner's two accounts only.
7. Vercel is on **Pro**: add Speed Insights.
