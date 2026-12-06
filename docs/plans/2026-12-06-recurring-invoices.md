# Recurring invoices (ismétlődő számlázás) — v1 build spec

Date: 2026-12-06 · Backlog item: `docs/loop-queue.md` "Recurring invoices
(ismétlődő számlázás)" (owner request 2026-11-05) · Design: Claude Design canvas
`3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row "Ismétlődő számlák" (artboards
`RecurringList`, `RecurringSheet`, `RecurringStates`, `RecurringMobile`).

## 0. Scope and gates

**In v1:** save an issued invoice or a draft as a recurring template (partner,
lines, currency, language, payment method/terms, schedule monthly / quarterly /
yearly, start date, optional end date *or* count). A daily cron turns each due
template into a **draft** and notifies the user. The user reviews and issues it
on the existing path, so numbering (`document_sequence`), the MNB rate on the
issue date, NAV submission and plan-limit checks (`assertCanIssueDocument`, which
only runs on issuance — drafts are free) are untouched. A template list under
Számlák: pause / resume, edit, delete, next run date.

**NAV-GATED, not in v1 (do not build, do not stub):**
- automatic issuing (draft → issued → NAV without a human click);
- any default teljesítés-date rule for a recurring period.

**Teljesítés date.** The generated draft carries **no** teljesítés date; the
user confirms it on the draft before issuing, and the system never derives it
from the period, the run day or the source invoice. The MNB exchange rate for a
foreign-currency draft follows the owner decision of 2026-09-22 (the rate of
the teljesítés date, falling back to the issue date) and is set on the issue
path, never copied onto the draft. **The "no teljesítés date on generated
drafts" rule and the handling of the stale issue date are an owner tax/legal
sign-off item and are PR 2** (§4, §9).

**PR 1 ships no live cron.** The cron route and its logic are built and tested,
but the route is **not** registered in `vercel.json`, so no generated draft can
exist in production until PR 2's issue guard (no fulfilment date, stale issue
date) is signed off by the owner. **PR 2 must register the cron.**

## 1. Data model (additive only — two new tables, no change to `invoice`)

`userId` is the billing account, exactly as on `invoice`: `requireSession`
(`lib/api/session.ts`) already swaps `session.user.id` to the selected account,
so scoping every query by `userId = session.user.id` is the billing-account
check. Add to `db/schema.ts`, then `drizzle-kit generate` (migration `0019_recurring-invoices.sql`;
`0018` is the shared rate limit, PR #151, which PR 1 stacks on — regenerate if
the numbering moves).

### `recurring_invoice_template`

| column | type | null | notes |
|---|---|---|---|
| `id` | text PK | no | `createId()` |
| `user_id` | text FK `user.id` cascade | no | billing account |
| `company_id` | text FK `company.id` set null | yes | as on `invoice` |
| `client_id` | text FK `client.id` set null | yes | live partner; null after partner delete |
| `client_name` | text | no | snapshot for the list and for the "partner missing" case |
| `source_invoice_id` | text FK `invoice.id` set null | yes | provenance only |
| `document_type` | text | no, default `'invoice'` | v1 accepts `invoice` only (see Q4) |
| `currency` | text | no, default `'HUF'` | |
| `language` | text | yes | `hu`/`en`/… as `invoice.language` |
| `payment_method` | text | yes | `transfer`/`cash`/`card`/`other` |
| `payment_term_days` | integer | no, default 8 | source `dueDate − issueDate`, else `company.defaultPaymentTermDays`, else 8 |
| `notes` | text | yes | source notes with any legacy `Teljesítés: …` line removed |
| `line_items` | jsonb | no | array of `{description, quantity, unitPrice, unit, vatRate, vatCategory, vatExemptionReason, comment, sortOrder}` — no ids |
| `net_total` / `gross_total` | numeric(12,2) | no | denormalised for the list; recomputed on every write with `lib/invoices/calculations.ts` |
| `frequency` | text | no | `monthly` \| `quarterly` \| `yearly` |
| `start_date` | text | no | `YYYY-MM-DD`, Europe/Budapest; the schedule anchor |
| `end_date` | text | yes | inclusive; mutually exclusive with `max_occurrences` |
| `max_occurrences` | integer | yes | ≥ 1 |
| `occurrences_created` | integer | no, default 0 | drafts actually created |
| `next_run_date` | text | yes | `YYYY-MM-DD`; null once finished |
| `status` | text | no, default `'active'` | `active` \| `paused` \| `finished` |
| `paused_reason` | text | yes | `user` \| `partner_missing` |
| `last_run_at` | timestamp | yes | |
| `created_at` / `updated_at` | timestamp | no, defaultNow | |

Indexes: `recurring_template_user_idx (user_id)`;
`recurring_template_due_idx (status, next_run_date)` for the cron query.
A CHECK is not used (Drizzle push stays additive); the "end date XOR count" rule
is enforced in `lib/recurring/validate.ts`.

### `recurring_invoice_run` — the per-period idempotency key

| column | type | null | notes |
|---|---|---|---|
| `id` | text PK | no | |
| `template_id` | text FK template **set null** | **yes** | null after the template is deleted; the run (and its draft link) survives |
| `user_id` | text FK `user.id` cascade | no | scoping for the invoice lookup |
| `period_date` | text | no | the scheduled occurrence date, `YYYY-MM-DD` |
| `status` | text | no | `created` \| `skipped` |
| `invoice_id` | text FK `invoice.id` set null | yes | the generated draft (null for `skipped`); kept when the template is deleted |
| `created_at` | timestamp | no, defaultNow | |

Indexes: **`uniqueIndex("recurring_run_template_period_unique_idx").on(templateId, periodDate)`**
— the guarantee that one period never yields two drafts; `recurring_run_invoice_idx (invoice_id)`
for the draft banner lookup.

Deleting a template **keeps its runs**: `template_id` becomes NULL (Postgres
treats NULLs as distinct in the unique index, so orphaned runs never collide)
and `invoice_id` stays. A generated draft therefore keeps its recurring origin,
and PR 2's issue guard looks drafts up through the run table by `invoice_id`
(not through the template). The drafts and invoices themselves are ordinary
`invoice` rows.

## 2. Schedule maths — `lib/recurring/schedule.ts` (pure, no DB, no `Date.now()`)

All dates are `YYYY-MM-DD` strings, arithmetic on `Date.UTC` only (same approach
as `lib/dates/iso-day.ts`), so no DST or server-timezone drift.

```ts
type Frequency = "monthly" | "quarterly" | "yearly";       // step = 1 | 3 | 12 months
occurrenceDate(startDate, frequency, n): string             // n = 0,1,2…
nextOccurrenceOnOrAfter(startDate, frequency, day): { n: number; date: string }
dueOccurrences(template, today): string[]                   // all occurrence dates in (lastHandled, today], capped by end rule
previewRuns(input, today, count = 3): string[]              // for the sheet
```

- **Month-end clamping — anchor on the start day.** `occurrenceDate` always adds
  `n × step` months to the **start date**, never to the previous occurrence, and
  clamps the day to the target month's length: `day = min(startDay, daysInMonth)`.
  Start 2027-01-31 monthly → 01-31, 02-28, 03-31, 04-30, 05-31. (Chaining from
  the previous run would drift to the 28th forever — that is the bug to test for.)
- **Leap years.** Start 2028-01-31 monthly → 2028-02-29. Start 2028-02-29 yearly
  → 2029-02-28, 2030-02-28, 2031-02-28, 2032-02-29.
- **Quarterly / yearly** are the same function with step 3 / 12. Start
  2026-11-30 quarterly → 2027-02-28, 2027-05-30, 2027-08-30.
- **End date vs count.** `end_date` is inclusive: an occurrence on the end date
  still runs; the first occurrence after it finishes the template.
  `max_occurrences` counts **drafts created** (`occurrences_created`), not
  calendar periods — a paused or skipped period does not use one up. Both null =
  open-ended. Both set = validation error. When neither rule leaves a next
  occurrence: `status = 'finished'`, `next_run_date = null`.
- **Timezone.** "Today" is `todayBudapestIso(now)` (`lib/dates/iso-day.ts`). The
  cron runs at **04:00 UTC** = 05:00 CET / 06:00 CEST, i.e. always early morning
  of the same Budapest calendar day in both DST states (the existing crons run
  at 06:00 and 09:00 UTC). A template is due when `next_run_date <= today`, so a
  late or retried run still picks it up.
- **Catch-up when the cron missed days — decision: create only the latest missed
  period, record the earlier ones as `skipped` runs.** Reasons: (1) a generated
  draft has no period-specific data in v1 (no teljesítés date, no period text),
  so N missed periods would be N indistinguishable drafts; (2) after an outage
  the user would get a burst of drafts that are easy to issue twice by mistake —
  for an invoicing product a missing draft is recoverable ("Másolat"), a
  duplicate issued invoice needs a storno; (3) the notification states how many
  periods were skipped, so nothing is silent. A one-day outage is not affected:
  `<=` means the period is simply created a day late.
- **Start date** must be `>= today` (Budapest) when given on create. When it is
  omitted, the default is the source issue date + one interval, **clamped to
  the first occurrence on or after today** (`defaultStartDate`), so a template
  made from an old invoice does not start in the past and does not immediately
  re-create the invoice it came from.
- **Edit / resume rule (`nextRunAfter`).** When the start date, frequency, end
  date or count is edited, or a paused template is resumed, the next run is the
  first occurrence that is **later than the latest run's `period_date`** (created
  or skipped), **in a later calendar period than it** (month / quarter / year,
  matching the frequency) **and on or after today (Budapest)**, subject to the
  end rule. Example: a draft was created for 01-01, then the start is edited to
  01-15: the next run is 02-15, not a second January draft. Periods that passed
  while paused are not back-filled and not recorded. Existing run rows stay (the
  unique key is the last line of defence).

## 3. Cron — `app/api/cron/recurring-invoices+api.ts`

- **`vercel.json` is NOT changed in PR 1** (no live cron until the PR 2 issue
  guard is signed off). **PR 2 must add**
  `{ "path": "/api/cron/recurring-invoices", "schedule": "0 4 * * *" }`; a test
  in PR 1 asserts it is not registered yet.
- **Auth:** the same inline pattern as `app/api/cron/nav-receipt-report+api.ts`
  (lines 13-15): `GET` only, `Authorization: Bearer $CRON_SECRET`, fail closed
  when `CRON_SECRET` is unset, `Response.json({ error: "Unauthorized" }, { status: 401 })`.
  No session-triggered variant in v1.
- **Work:** `lib/recurring/run.ts` → `runRecurringInvoices(now, { store })`
  (persistence behind `RecurringStore`, `lib/recurring/store.ts`, so the logic is
  tested without Postgres):
  1. `today = todayBudapestIso(now)`; select `status = 'active' AND next_run_date <= today`
     ordered by `(next_run_date, id)`, **limit 50**. `runInTransaction`
     (`db/transaction.ts`) opens a new Pool per call, so the run also keeps a
     **time budget**: no new template is started after about 40 s. Hitting either
     sets `truncated: true`; the next day's run continues (`<=` makes that safe).
  2. Per template, in its own `try/catch` and its own transaction:
     - **lock first:** `SELECT … FOR UPDATE` the template row, and skip when it is
       no longer `active` or its `next_run_date` differs from what the due query
       saw (paused / edited / already advanced since). `advanceTemplate` also
       filters `status = 'active'`. `updateTemplate` (edit, pause, resume) takes
       the same row lock in its own transaction and reads the latest run period
       under it, so a PATCH cannot interleave with the cron;
     - compute `dueOccurrences`; load the live `client` row (by `client_id` +
       `user_id`). Missing → pause the template (`paused_reason='partner_missing'`),
       notify, count as `skipped`, not as a failure;
     - insert `skipped` runs for all but the last due period (`onConflictDoNothing`);
     - **claim** the last period: `insert … values({templateId, periodDate, status: 'created'}).onConflictDoNothing().returning()`.
       No row returned → another run already handled it → just advance the
       template and stop;
     - build the draft (§4) and insert `invoice` + `invoice_line_item` rows with
       `insertDraftInvoice` (`lib/invoices/service.ts`), set `run.invoice_id`;
     - update the template guarded by `WHERE id = ? AND next_run_date = ?`:
       `occurrences_created + 1`, `last_run_at`, new `next_run_date` or `finished`.
       A guard miss (the template was edited meanwhile) rolls the draft back and
       counts as `skipped`.
  3. After commit: notification (§3.1). A notification failure goes to
     `reportError` but never undoes the draft.
- **Failure handling:** per-template errors are collected as `{ id: templateId, error }`;
  for each call `reportError(error, { source: "cron:recurring-invoices", templateId })`,
  then once `alertCronFailures({ cron: "recurring-invoices", now, total, failures })`
  (`lib/monitoring/report-error.ts`, `lib/monitoring/cron-alert.ts`, merged in PR #149).
  Template ids only in the alert — no partner names or tax numbers, as that
  module requires. The route answers 200 with
  `{ processed, created, skipped, failed, truncated }` (the failure details are
  not returned); 500 (and `reportError`)
  only when the run could not happen at all (the due query throws), which is the
  signal Vercel retries on. A failed template keeps its `next_run_date`, so the
  next run retries it; the unique key makes the retry safe.

### 3.1 Notification

- Add `"recurring_draft"` to `NOTIFICATION_TYPES` (`lib/notifications/types.ts`).
- `createNotificationOnce(template.userId, { type: "recurring_draft",
  referenceKey: "recurring:<templateId>:<periodDate>",
  title: encodeNotificationText("notifications.content.recurringDraftTitle"),
  body: encodeNotificationText("notifications.content.recurringDraftBody", { clientName, skipped }),
  href: "/invoices/<draftId>/edit" })` — keys, not prose (`lib/notifications/i18n.ts`).
- Recipient is the billing account (`template.user_id`), like every other
  notification today. No e-mail in v1 (see Q3).

## 4. What a generated draft copies — `lib/recurring/build-draft.ts` (pure)

Build the `Invoice` field by field from the template. **Do not spread a source
invoice** (`duplicateInvoice` in `lib/invoices/service.ts` does, and so carries
dates and the exchange rate — not acceptable here).

| Copied from the template | Taken live at generation | Must NOT be copied / set |
|---|---|---|
| line items (new ids), `currency`, `language`, `paymentMethod`, `notes`, `documentType` | partner name, tax number, EU VAT number, address snapshot from the current `client` row; `invoice.company_id` from the template's `company_id` | `invoiceNumber` (stays `""`), `exchangeRate` (null — set on the issue path, MNB rate per the 2026-09-22 decision: teljesítés date, falling back to the issue date), **`fulfillmentDate` (null)**, `originalInvoiceId`, `modifiesInvoiceId`, `modificationIndex`, `convertedFromInvoiceId`, `paidAt`, `paidAmount`, `paymentLink`, `pdfTemplateSnapshot`, `issuedAt`, any `nav_submission` row |

- `status = "draft"`. `issueDate` = generation day (Budapest) because the column
  is NOT NULL; it is a placeholder the composer re-validates. `dueDate` =
  `issueDate + payment_term_days` (`addDaysIso`).
- **companyId.** `insertDraftInvoice` leaves `invoice.company_id` NULL, exactly
  like every normal draft (the composer save path passes none, and
  `writeInvoiceRows` resets it anyway). The template keeps its own `company_id`.

- **PR 2, owner tax/legal sign-off required: teljesítés date and stale issue
  date.** PR 1 stores the draft with a null `fulfillment_date` and an
  `issue_date` equal to the generation day (the column is NOT NULL; it is a
  placeholder). Today the composer falls back to the issue date when the
  fulfilment date is empty (`useInvoiceComposer.ts`, around line 147), and
  `resolveFulfillmentDate`, the NAV XML and the exports do the same. PR 2 must
  therefore (a) switch that fallback off for drafts with a `recurring_invoice_run`
  row (looked up by `invoice_id`), show the field empty and required with the
  banner, keep "Kiállítás" disabled until it is filled, and add the server
  guard in `upsertInvoice` (422 `fulfillment_date_required`); (b) decide how a
  stale issue date is handled when the user issues days after generation. Both
  touch the issue path and the teljesítés rule, so they need explicit owner
  tax/legal sign-off before PR 2 merges and before the cron is registered.
  PR 1 changes neither `getInvoiceById` nor `resolveFulfillmentDate`.

## 5. API routes and hooks

All under `/api/invoices/recurring…`, so `ACCOUNTANT_WRITABLE` (`/^\/api\/invoices(\/|$)/`)
and the viewer read rule in `lib/workspaces/permissions.ts` already cover them —
add cases to `permissions.test.ts`, no rule change. Every handler starts with
`requireSession` → `unauthorizedResponse()`, and every query filters
`user_id = session.user.id`; a template of another account answers 404.

| Route | Does |
|---|---|
| `GET /api/invoices/recurring` | list, ordered `status` (active first), `next_run_date` |
| `POST /api/invoices/recurring` | body `{ sourceInvoiceId, frequency, startDate, endDate?, maxOccurrences?, paymentTermDays?, paymentMethod? }`; loads the source with `getInvoiceById(session.user.id, id)` (404 if not this account's), rejects `storno`/`modify`/`advance`/`proforma` and cancelled sources with 422 |
| `GET /api/invoices/recurring/[id]` | one template |
| `PATCH /api/invoices/recurring/[id]` | schedule, payment terms/method, language, notes; `status: "paused" \| "active"` for pause / resume; optional `sourceInvoiceId` re-snapshots partner + lines + currency from another invoice or draft of the same account |
| `DELETE /api/invoices/recurring/[id]` | hard delete (runs are kept with `template_id` NULL; drafts stay) |
| `GET /api/cron/recurring-invoices` | §3 |

`app/api/invoices/recurring+api.ts` is a static segment next to `[id]+api.ts`
(static wins, as `preview/` does today). Validation lives in
`lib/recurring/validate.ts`, persistence in `lib/recurring/service.ts`.

Hooks (PR 2, with the UI): `hooks/useRecurringInvoices.ts` — `{ templates, loading, error, refresh,
create, update, pause, resume, remove }` over `apiFetch` (`credentials: "include"`),
same shape as `hooks/useBank.ts`.

## 6. UI (PR 2) — follow the canvas artboards

- **Routes** in `lib/navigation.ts`: `recurringInvoices: "/invoices/recurring"`
  (screen `app/(app)/invoices/recurring.tsx`, static next to `[id]`, like `bank/`).
  Create/edit is a sheet, not a route. Tests: `lib/navigation.test.ts`;
  breadcrumb "Számlák › Ismétlődő számlák" in `lib/app-navigation.ts` + test.
  Entry points: a "Ismétlődő számlák" link in the Számlák list header (next to
  the bank link), and "Ismétlődővé teszem" in the invoice / draft row menu and
  detail actions, beside "Másolat". Do not add a sidebar item.
- **List** (`RecurringList`, `RecurringMobile`): Dóri's list pattern — table on
  desktop, cards on mobile; columns partner + first line, schedule, next run,
  gross amount, status chip; row actions pause/resume, edit, delete (confirm
  dialog). Empty state is an early return outside `FlatList` (AGENTS.md §3).
- **Sheet** (`RecurringSheet`): frequency segmented control, start date, end =
  none / date / count, live preview of the next 3 dates from `previewRuns`
  (same pure function as the server), the month-end hint when the start day is
  29–31, and the fixed note that a draft — not an invoice — is created.
- **Draft banner + notification** (`RecurringStates`).
- `className` only, `webDomProps` on any new `*.web.tsx` (AGENTS.md §1–2).

## 7. i18n (hu + en; ar/fa/es/ru fall back)

New `recurring` namespace in `lib/i18n/locales/{hu,en}.ts`; `parity.test.ts` must stay green.

| key | hu | en |
|---|---|---|
| `recurring.title` | Ismétlődő számlák | Recurring invoices |
| `recurring.subtitle` | A megadott napon piszkozat készül. Te ellenőrzöd és te állítod ki. | A draft is created on the scheduled day. You review and issue it. |
| `recurring.makeRecurring` | Ismétlődővé teszem | Make recurring |
| `recurring.frequency.monthly` / `.quarterly` / `.yearly` | Havonta / Negyedévente / Évente | Monthly / Quarterly / Yearly |
| `recurring.startDate` | Első alkalom | First run |
| `recurring.end.none` / `.date` / `.count` | Nincs vége / Dátumig / Alkalmak száma | No end / Until a date / Number of runs |
| `recurring.preview` | Következő 3 alkalom | Next 3 runs |
| `recurring.monthEndHint` | Rövidebb hónapban a hónap utolsó napján készül. | In shorter months it runs on the last day. |
| `recurring.draftNote` | Piszkozat készül, nem számla. A teljesítés dátumát minden alkalommal te adod meg. | A draft is created, not an invoice. You set the fulfilment date each time. |
| `recurring.nextRun` | Következő alkalom | Next run |
| `recurring.status.active` / `.paused` / `.finished` | Aktív / Szüneteltetve / Befejezve | Active / Paused / Finished |
| `recurring.pausedPartnerMissing` | Szünetel: a partner törölve lett. | Paused: the partner was deleted. |
| `recurring.actions.pause` / `.resume` / `.edit` / `.delete` | Szüneteltetés / Folytatás / Szerkesztés / Törlés | Pause / Resume / Edit / Delete |
| `recurring.deleteConfirm` | Törlöd az ismétlődést? A már elkészült számlák megmaradnak. | Delete this schedule? Invoices already created are kept. |
| `recurring.empty.title` / `.body` | Még nincs ismétlődő számlád / Nyiss meg egy számlát vagy piszkozatot, és válaszd az „Ismétlődővé teszem” lehetőséget. | No recurring invoices yet / Open an invoice or draft and choose "Make recurring". |
| `recurring.draftBanner` | Ismétlődő számlából készült – ellenőrizd a teljesítés dátumát, majd állítsd ki. | Created from a recurring invoice – check the fulfilment date, then issue it. |
| `recurring.fulfillmentRequired` | Add meg a teljesítés dátumát. | Enter the fulfilment date. |
| `recurring.errors.*` | `startInPast`, `endBeforeStart`, `endAndCount`, `sourceNotAllowed` | same |
| `notifications.content.recurringDraftTitle` | Elkészült az ismétlődő számla piszkozata | Your recurring invoice draft is ready |
| `notifications.content.recurringDraftBody` | {{clientName}} · Ellenőrizd a teljesítés dátumát, majd állítsd ki. | {{clientName}} · Check the fulfilment date, then issue it. |
| `notifications.content.recurringSkipped` | {{count}} korábbi alkalom kimaradt. | {{count}} earlier runs were skipped. |
| `notifications.content.recurringPartnerMissingTitle` | Ismétlődő számla szünetel: hiányzik a partner | Recurring invoice paused: partner missing |
| `nav.breadcrumb.recurring` | Ismétlődő számlák | Recurring invoices |

No marketing copy in this item (`marketing/` stays untouched until it ships).

## 8. Test plan (TDD, tests mock `@/db`)

- **`lib/recurring/schedule.test.ts`** — Jan 31 monthly → Feb 28 → Mar 31 (anchor,
  no drift); leap Feb 29 (2028) and yearly Feb 29 → Feb 28 → … → Feb 29 2032;
  quarterly Nov 30 → Feb 28; end date inclusive / first run after end finishes;
  count counts created drafts only; open-ended; resume skips paused periods;
  `dueOccurrences` after a 3-period gap returns 3 dates, last one is the one to
  create; `previewRuns` honours the remaining count; Budapest "today" at
  22:30 UTC and 23:30 UTC in winter and summer.
- **`lib/recurring/build-draft.test.ts`** — every "must NOT copy" field in §4 is
  blank; `fulfillmentDate` undefined; new line ids; live partner data wins over
  the snapshot; `dueDate = issueDate + term`.
- **`lib/recurring/validate.test.ts`** — end XOR count, start in the past, bad
  frequency, disallowed source types.
- **`lib/recurring/run.test.ts`** — idempotency: second run the same day creates
  nothing (conflict on the run key); two interleaved runs create one draft;
  one failing template does not stop the others and keeps its `next_run_date`;
  partner missing → paused + notified, not failed; limit → `truncated`;
  notification `referenceKey` per period; finished template is not selected.
- **`__tests__/api/cron/recurring-invoices.test.ts`** — not in `vercel.json`, fail closed without
  `CRON_SECRET`, 401 on a wrong bearer, 200 result shape, 500 + `reportError`
  when the run throws, `alertCronFailures` called with template ids only.
- **`__tests__/api/invoices/recurring*.test.ts`** — 401 without a session; a
  template or source invoice of another account → 404 (billing-account scoping);
  create / patch / pause / resume / delete happy paths; accountant may write,
  viewer may only read (`permissions.test.ts`).
- **`db/schema.test.ts`** — both tables, the unique run index, the due index.
- **PR 2:** `hooks/useRecurringInvoices.test.tsx` (mock `apiFetch`); component
  tests for the list (rows, empty state, actions), the sheet (preview updates,
  month-end hint, end XOR count), the draft banner (empty required teljesítés
  field, issue disabled); `lib/navigation.test.ts`, `lib/app-navigation.test.ts`;
  `upsertInvoice` guard test (`fulfillment_date_required`); one Playwright web
  flow: make recurring → list → pause.

## 9. PR split

1. **`feat/recurring-invoices-core`** — schema + migration `0019`, `lib/recurring/*`,
   CRUD routes, the cron route and its logic (**not registered in `vercel.json`**),
   notification type and hu/en notification keys, tests. No UI, no hooks, no
   change to the issue path. Stacked on PR #151 (`feat/shared-rate-limit`,
   migration 0018). Additive migration → Ship may `db:push`. Not NAV-gated
   (creates drafts only, and none are created in production because nothing
   schedules the cron).
2. **`feat/recurring-invoices-ui`** — route, list screen, sheet, entry points,
   draft banner, hook, remaining i18n, the composer / `resolveFulfillmentDate` /
   NAV XML / export changes that switch off the issue-date fallback for
   recurring-origin drafts, the `fulfillment_date_required` guard, the stale
   issue date handling, **and the `vercel.json` cron registration**. Stacked on
   PR 1. It touches the issue path and the teljesítés rule → **owner tax/legal
   sign-off before merge**; the cron is registered only with that sign-off.

## 10. Open questions for the owner (max 5)

1. **Catch-up:** v1 creates only the latest missed period and reports the rest
   as skipped. OK, or should every missed period become its own draft?
2. **Count semantics:** "12 alkalom" = 12 drafts created (paused periods do not
   count). OK, or should it mean 12 calendar periods from the start date?
3. **Notification channel:** in-app only in v1. Do you also want an e-mail when
   a draft is ready? (v1 `sendEmail=false` decision of 2026-09-22 suggests no.)
4. **Document types:** v1 allows normal invoices only. Should a díjbekérő
   (proforma) also be allowed as a recurring template?
5. **Editing content:** v1 changes the partner / lines of a template by
   re-snapshotting from another invoice or draft. Is an inline line editor in
   the sheet needed for v1, or can it wait?
