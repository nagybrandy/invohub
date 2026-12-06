# Recurring invoices (ismétlődő számlázás) — v1 build spec

Date: 2026-12-06 · Backlog item: `docs/loop-queue.md` "Recurring invoices
(ismétlődő számlázás)" (owner request 2026-11-05) · Design: Claude Design canvas
`3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row "Ismétlődő számlák" (artboards
`RecurringList`, `RecurringSheet`, `RecurringStates`, `RecurringMobile`,
`RecurringMissed`, `RecurringMissedMobile`; canvas version `1796583871-5cbd`).

**Updated 2026-12-06 (owner decisions, §10):** the catch-up rule changed —
missed periods are no longer silently skipped; the user is told and chooses
which of them get a draft (§2, §3, §3.2, §5, §6.1). Everything marked
"PR 1" below is what PR #152 built; the missed-periods work is PR 2.

## 0. Scope and gates

**In v1:** save an issued invoice or a draft as a recurring template (partner,
lines, currency, language, payment method/terms, schedule monthly / quarterly /
yearly, start date, optional end date *or* count). A daily cron turns each due
template into a **draft** and notifies the user. The user reviews and issues it
on the existing path, so numbering (`document_sequence`), the MNB rate on the
issue date, NAV submission and plan-limit checks (`assertCanIssueDocument`, which
only runs on issuance — drafts are free) are untouched. A template list under
Számlák: pause / resume, edit, delete, next run date. When the cron missed periods
(downtime), the user is told and picks which missed periods get a draft
("Kimaradt alkalmak", §3.2, §6.1).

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
| `status` | text | no | `created` \| `skipped` \| `missed` (PR 2: a period the cron did not run on and the user has not decided about yet) |
| `invoice_id` | text FK `invoice.id` set null | yes | the generated draft (null for `skipped` and `missed`); kept when the template is deleted |
| `created_at` | timestamp | no, defaultNow | |

Indexes: **`uniqueIndex("recurring_run_template_period_unique_idx").on(templateId, periodDate)`**
— the guarantee that one period never yields two drafts; `recurring_run_invoice_idx (invoice_id)`
for the draft banner lookup.

**`missed` needs no migration.** `status` is plain `text` with no CHECK and no
enum (`drizzle/0019_recurring-invoices.sql`: `"status" text NOT NULL`), so the
new value is a code-only change: update the `/** created | skipped */` comment
in `db/schema.ts`; `drizzle-kit generate` must produce **no** new file (assert
it in `lib/recurring/migration.test.ts`). The missed rows of a template are
read through the existing unique index (its leading column is `template_id`),
so no new index either.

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
  calendar periods — a paused, missed or dismissed period does not use one up
  (a draft created later for a missed period does, §3.2). Both null =
  open-ended. Both set = validation error. When neither rule leaves a next
  occurrence: `status = 'finished'`, `next_run_date = null`.
- **Timezone.** "Today" is `todayBudapestIso(now)` (`lib/dates/iso-day.ts`). The
  cron runs at **04:00 UTC** = 05:00 CET / 06:00 CEST, i.e. always early morning
  of the same Budapest calendar day in both DST states (the existing crons run
  at 06:00 and 09:00 UTC). A template is due when `next_run_date <= today`, so a
  late or retried run still picks it up.
- **Catch-up when the cron missed days — owner decision 2026-12-06: tell the
  user and let them choose.** Interpretation built here (stated so the owner
  can correct it): the **latest** due period is still created automatically,
  exactly as before; every **earlier** due period is recorded as a run with
  status **`missed`** (no draft, `invoice_id` null) instead of `skipped`. The
  user is notified (§3.1), sees a "N kimaradt alkalom" badge on the template
  (§6.1) and can, per period, **create a draft** (run → `created`) or
  **dismiss** it (run → `skipped`) — §3.2. Nothing is pre-selected and nothing
  expires: a `missed` run waits until the user decides. Why not a draft for
  every missed period automatically: after an outage that is a burst of drafts
  that are easy to issue twice by mistake, and a duplicate issued invoice needs
  a storno. A one-day outage is not affected: `<=` means the period is simply
  created a day late and nothing is `missed`.
  `skipped` now means only "the user dismissed it". Periods that pass while a
  template is **paused** are still neither back-filled nor recorded (unchanged).
- **Start date** must be `>= today` (Budapest) when given on create. When it is
  omitted, the default is the source issue date + one interval, **clamped to
  the first occurrence on or after today** (`defaultStartDate`), so a template
  made from an old invoice does not start in the past and does not immediately
  re-create the invoice it came from.
- **Edit / resume rule (`nextRunAfter`).** When the start date, frequency, end
  date or count is edited, or a paused template is resumed, the next run is the
  first occurrence that is **later than the latest run's `period_date`** (created,
  skipped or missed), **in a later calendar period than it** (month / quarter / year,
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
     - insert **`missed`** runs for all but the last due period
       (`onConflictDoNothing`; PR 2 renames `recordSkipped` → `recordMissed` and
       changes the inserted status — PR 1 inserted `skipped`);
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
  `{ processed, created, skipped, missed, failed, truncated }` (`missed` = number of
  period rows recorded as missed in this run; the failure details are
  not returned); 500 (and `reportError`)
  only when the run could not happen at all (the due query throws), which is the
  signal Vercel retries on. A failed template keeps its `next_run_date`, so the
  next run retries it; the unique key makes the retry safe.

### 3.1 Notification

- Add `"recurring_draft"` to `NOTIFICATION_TYPES` (`lib/notifications/types.ts`).
- **Draft ready** (unchanged): `createNotificationOnce(template.userId, { type: "recurring_draft",
  referenceKey: "recurring:<templateId>:<periodDate>",
  title: encodeNotificationText("notifications.content.recurringDraftTitle"),
  body: encodeNotificationText("notifications.content.recurringDraftBody", { clientName }),
  href: "/invoices/<draftId>/edit" })` — keys, not prose (`lib/notifications/i18n.ts`).
  The body no longer mentions skipped periods: **remove**
  `recurringDraftBodySkipped` (hu + en) and its branch in `notify()`.
- **Missed periods** (new, PR 2): when the run recorded at least one `missed`
  period for the template, a **second** notification, same type
  `recurring_draft` (no new entry in `NOTIFICATION_TYPES`):
  `referenceKey: "recurring-missed:<templateId>:<latest missed periodDate>"`,
  `title: recurringMissedTitle`, `body: recurringMissedBody { clientName, count }`
  (`count` = periods recorded as missed in this run),
  `href: "/invoices/recurring?missed=<templateId>"` — the list opens the
  chooser for that template (§6.1). The id is the only thing in the query
  string. One notification per detection, not one per period. Creating or
  dismissing missed periods by hand sends no notification.
- Recipient is the billing account (`template.user_id`), like every other
  notification today. No e-mail in v1 (see Q3).

### 3.2 Missed periods — the user chooses (PR 2) — `lib/recurring/missed.ts`

`resolveMissedPeriods(userId, templateId, { periodDates, action }, now, { store })`,
persistence behind the same `RecurringStore` pattern, **one transaction**:

1. `SELECT … FOR UPDATE` the template **with `user_id = userId`** — none → 404.
   This is the same row lock the cron and `updateTemplate` take, so the three
   cannot interleave. The template may be `active`, `paused` or `finished`.
2. Load its runs for the requested dates. A date with **no run row** → 422
   `not_missed`, nothing changed. Rows that are already `created` or `skipped`
   (double click, second tab, another user of the account) are left alone and
   returned in `alreadyHandled` — the call stays idempotent and answers 200.
3. **`action: "dismiss"`** — `UPDATE run SET status='skipped' WHERE template_id=?
   AND period_date IN (…) AND status='missed' RETURNING period_date`.
4. **`action: "create"`** — `pending` = the requested rows still `missed`.
   - **Count limit:** when `max_occurrences` is set and
     `pending.length > max_occurrences − occurrences_created` → 422
     `missed_exceeds_remaining` with `allowed` (the number still possible, may
     be 0); nothing changed. (`end_date` does not limit this: a missed period
     was inside the schedule when it was missed.)
   - Load the live `client` (by `client_id` + `user_id`); missing → 422
     `partner_missing`, nothing changed.
   - Per pending date, ascending: **claim** with the guarded update
     `UPDATE run SET status='created' WHERE template_id=? AND period_date=? AND
     status='missed' RETURNING id`. No row → someone else took it → skip (goes to
     `alreadyHandled`). Row → `buildDraftInvoice(template, client, today, now)`
     (§4 — an ordinary recurring draft: `issueDate` = today, **no** teljesítés
     date), `insertDraft`, `linkRunInvoice`. The unique
     `(template_id, period_date)` key plus the `status='missed'` guard is the
     idempotency: a period can never get a second draft.
   - Template: `occurrences_created += created.length`, `updated_at`. It
     **counts toward `max_occurrences`**; when the count is now reached →
     `status='finished'`, `next_run_date=null` (the cron's lock re-check then
     skips it). `next_run_date` and `last_run_at` are otherwise untouched.
5. Result: `{ created: [{ periodDate, invoiceId }], dismissed: string[],
   alreadyHandled: string[], template }` (`template` is the refreshed DTO with
   its remaining `missedPeriods`).

Which draft belongs to which period: the draft banner shows the run's
`period_date` ("2026. okt. 1-i alkalom", `RecurringStates`), read through the
run row by `invoice_id` — the same lookup the issue guard uses. So two drafts
made for two missed periods are distinguishable.

No backfill: the cron is not registered before PR 2, so no production
`skipped` row from the old rule exists.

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
- **PR 2 defaults built until the owner signs off (§10 Q5–Q6):**
  (a) *Teljesítés by hand.* A recurring-origin draft (has a
  `recurring_invoice_run` row by `invoice_id`, whatever the template's fate)
  cannot be issued without a fulfilment date the user entered: composer field
  empty + required, "Kiállítás" disabled, server guard in `upsertInvoice`
  → 422 `fulfillment_date_required`. No fallback to the issue date anywhere on
  that path (composer, `resolveFulfillmentDate`, NAV XML, exports).
  (b) *Stale issue date.* When such a draft is issued and its `issue_date` is
  **before today (Budapest)**, the server sets `issue_date = today` and moves
  `due_date` by the same number of days (i.e. `today + payment_term_days`
  unless the user changed the term on the draft — a hand-edited term is kept).
  A future issue date typed by the user is not touched by this rule (the
  existing issue-date validation applies). The composer shows the dates that
  will be used before the user confirms. Both stay **gated**: no merge and no
  cron registration without the owner's tax/legal sign-off.

## 5. API routes and hooks

All under `/api/invoices/recurring…`, so `ACCOUNTANT_WRITABLE` (`/^\/api\/invoices(\/|$)/`)
and the viewer read rule in `lib/workspaces/permissions.ts` already cover them —
add cases to `permissions.test.ts`, no rule change. Every handler starts with
`requireSession` → `unauthorizedResponse()`, and every query filters
`user_id = session.user.id`; a template of another account answers 404.

| Route | Does |
|---|---|
| `GET /api/invoices/recurring` | list, ordered `status` (active first), `next_run_date`. PR 2: every template DTO (here and in `[id]`) gains `missedPeriods: string[]` — the `period_date`s of its `missed` runs, ascending (one grouped query for the list, not one per template) |
| `POST /api/invoices/recurring` | body `{ sourceInvoiceId, frequency, startDate, endDate?, maxOccurrences?, paymentTermDays?, paymentMethod? }`; loads the source with `getInvoiceById(session.user.id, id)` (404 if not this account's), rejects `storno`/`modify`/`advance`/`proforma` and cancelled sources with 422 |
| `GET /api/invoices/recurring/[id]` | one template |
| `PATCH /api/invoices/recurring/[id]` | schedule, payment terms/method, language, notes; `status: "paused" \| "active"` for pause / resume; optional `sourceInvoiceId` re-snapshots partner + lines + currency from another invoice or draft of the same account |
| `DELETE /api/invoices/recurring/[id]` | hard delete (runs are kept with `template_id` NULL; drafts stay) |
| `POST /api/invoices/recurring/[id]/missed` (PR 2) | body `{ periodDates: string[], action: "create" \| "dismiss" }` → §3.2. Validation (422 `invalid_input`): `periodDates` is 1–24 unique `YYYY-MM-DD` strings, `action` is one of the two. 404 for a template of another billing account (never 403). 422 `not_missed` / `missed_exceeds_remaining` (+ `allowed`) / `partner_missing`. 200 `{ created, dismissed, alreadyHandled, template }` |
| `GET /api/cron/recurring-invoices` | §3 |

`app/api/invoices/recurring+api.ts` is a static segment next to `[id]+api.ts`
(static wins, as `preview/` does today). Validation lives in
`lib/recurring/validate.ts`, persistence in `lib/recurring/service.ts`.
The new route file is `app/api/invoices/recurring/[id]/missed+api.ts`
(`requireSession` first, `resolveIdParam`, error shape `{ error, code }` like
`[id]+api.ts`). It is under `/api/invoices/`, so an accountant may call it and
a viewer may not (POST) — add both cases to `permissions.test.ts`.

Hooks (PR 2, with the UI): `hooks/useRecurringInvoices.ts` — `{ templates, loading, error, refresh,
create, update, pause, resume, remove, createMissed(id, periodDates),
dismissMissed(id, periodDates) }` over `apiFetch` (`credentials: "include"`),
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
- **Draft banner + notification** (`RecurringStates`). The banner names the
  period ("… · 2026. dec. 31-i alkalom") from the run's `period_date`.
- **Missed periods** (`RecurringMissed`, `RecurringMissedMobile`) — §6.1.
- `className` only, `webDomProps` on any new `*.web.tsx` (AGENTS.md §1–2).

### 6.1 Missed periods ("Kimaradt alkalmak") — `RecurringMissed`, `RecurringMissedMobile`

- **List.** A template with `missedPeriods.length > 0` shows an amber
  "N kimaradt alkalom" badge that is a real button (44 px target): desktop —
  under the "Következő alkalom" cell; mobile — a full-width amber button
  "N kimaradt alkalom · Megnézem" on the card. Above the list, one amber
  banner when any template has missed periods ("2 ismétlődésnél kimaradt
  alkalom van…") with "Kimaradt alkalmak megnézése" (opens the first such
  template's chooser). `?missed=<templateId>` (from the notification) opens
  that template's chooser on load; an unknown id or a template without missed
  periods is ignored silently.
- **Chooser.** Desktop: centred dialog, 560 px. Mobile: bottom sheet, buttons
  stacked full width. Content, top to bottom: title "Kimaradt alkalmak";
  the template summary card (partner, first line + schedule, gross); the intro
  sentence; the list of missed dates, oldest first, one checkbox row each
  (56 px rows, the whole row is the label); "Mind kijelölése" / "Kijelölés
  törlése"; the remaining-count hint (only when `max_occurrences` is set); the
  amber note that a **draft — not an invoice —** is created with today's date
  and an empty teljesítés date; the dismiss note; the buttons.
- **Nothing is pre-selected** (decision). Reason: the whole point of the owner
  decision is that the user chooses; pre-selecting all would turn one stray
  click on the primary button into a burst of drafts — the exact risk the
  catch-up rule exists to avoid. With 0 selected both action buttons are
  disabled and show "(0)".
- **Buttons act on the selection:** primary "Piszkozat készítése (N)",
  secondary "Elvetés (N)", ghost "Bezárás". Dismissing is not undoable in v1
  (the note says so); it needs no extra confirm dialog because it is
  per-selection and deletes nothing.
- **Count limit.** `remaining = max_occurrences − occurrences_created`. Hint
  "Még {{remaining}} piszkozat készíthető ({{created}} / {{max}} alkalom kész)…".
  Selecting more than `remaining` shows the inline error and disables the
  primary button (dismiss stays enabled); the server enforces the same with
  `missed_exceeds_remaining`. `remaining = 0`: checkboxes disabled, no primary
  button, a single "Mind elvetése (N)".
- **After the call.** Close the chooser, refresh the list, show the result
  banner on the list: "N piszkozat elkészült." + "Piszkozatok megnyitása"
  (one draft → its editor; several → the Számlák list filtered to drafts),
  "N alkalom elvetve.", and — when `alreadyHandled` is not empty —
  "N alkalmat közben már kezeltek. A lista frissült." Errors
  (`partner_missing`, `not_missed`, network) stay inside the chooser as an
  inline `role="alert"`; the selection is kept.
- **States to build and test:** loading (buttons disabled, spinner in the
  pressed one), none selected, some selected, over the limit, limit reached,
  partner missing, success, partly already handled.
- Viewer role: badge and chooser are visible, both action buttons hidden (the
  API would refuse the POST).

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
| `notifications.content.recurringMissedTitle` | Kimaradt alkalmak egy ismétlődő számlánál | Missed runs on a recurring invoice |
| `notifications.content.recurringMissedBody` | {{clientName}} · {{count}} alkalom kimaradt. Válaszd ki, melyikhez készüljön piszkozat. | {{clientName}} · Missed runs: {{count}}. Choose which ones get a draft. |
| ~~`notifications.content.recurringDraftBodySkipped`~~ | removed (hu + en) | removed |
| `recurring.missed.badge` | {{count}} kimaradt alkalom | {{count}} missed |
| `recurring.missed.badgeOpen` | Megnézem | View |
| `recurring.missed.listBanner` | {{count}} ismétlődésnél kimaradt alkalom van. A legutóbbi alkalom piszkozata elkészült; a korábbiakról te döntesz. | {{count}} recurring invoices have missed runs. The latest draft was created; you decide about the earlier ones. |
| `recurring.missed.listBannerAction` | Kimaradt alkalmak megnézése | View missed runs |
| `recurring.missed.title` | Kimaradt alkalmak | Missed runs |
| `recurring.missed.intro` | Ezeken a napokon nem készült piszkozat, mert a rendszer nem futott. Válaszd ki, melyikhez készüljön most – semmit sem jelöltünk ki helyetted. | No draft was created on these days because the system did not run. Choose which ones should get one now – nothing is selected for you. |
| `recurring.missed.listLabel` | Kimaradt alkalmak ({{count}}) | Missed runs ({{count}}) |
| `recurring.missed.selectAll` / `.clearSelection` | Mind kijelölése / Kijelölés törlése | Select all / Clear selection |
| `recurring.missed.remaining` | Még {{remaining}} piszkozat készíthető ({{created}} / {{max}} alkalom kész). Minden itt készített piszkozat beleszámít a {{max}} alkalomba. | {{remaining}} more drafts can be created ({{created}} of {{max}} runs done). Every draft created here counts toward the {{max}} runs. |
| `recurring.missed.limitReached` | Az ismétlődés elérte a beállított alkalomszámot, ezért ezekhez már nem készíthető piszkozat. | This schedule has reached its number of runs, so no draft can be created for these. |
| `recurring.missed.draftNote` | Piszkozat készül, nem számla. A mai dátummal jön létre; a teljesítés dátumát te adod meg, és a számlát te állítod ki. | A draft is created, not an invoice. It gets today's date; you set the fulfilment date and you issue it. |
| `recurring.missed.dismissNote` | Az elvetett alkalomhoz itt később nem készíthető piszkozat. Számlát kézzel bármikor kiállíthatsz. | A dismissed run cannot get a draft here later. You can always issue an invoice by hand. |
| `recurring.missed.create` | Piszkozat készítése ({{count}}) | Create drafts ({{count}}) |
| `recurring.missed.dismiss` / `.dismissAll` | Elvetés ({{count}}) / Mind elvetése ({{count}}) | Dismiss ({{count}}) / Dismiss all ({{count}}) |
| `recurring.missed.close` | Bezárás | Close |
| `recurring.missed.created` / `.openDrafts` | {{count}} piszkozat elkészült. Add meg a teljesítés dátumát, majd állítsd ki. / Piszkozatok megnyitása | {{count}} drafts created. Enter the fulfilment date, then issue. / Open drafts |
| `recurring.missed.dismissed` | {{count}} alkalom elvetve. | {{count}} runs dismissed. |
| `recurring.missed.alreadyHandled` | {{count}} alkalmat közben már kezeltek. A lista frissült. | {{count}} runs were already handled. The list was refreshed. |
| `recurring.errors.missedExceedsRemaining` | Legfeljebb {{allowed}} piszkozat készíthető még ehhez az ismétlődéshez. | At most {{allowed}} more drafts can be created for this schedule. |
| `recurring.errors.notMissed` | Ez az alkalom már nem választható. Frissítsd a listát. | This run can no longer be chosen. Refresh the list. |
| `recurring.errors.partnerMissing` | A partner törölve lett. Válassz partnert az ismétlődésnél, utána készíthetsz piszkozatot. | The partner was deleted. Pick a partner on the schedule, then create the draft. |
| `recurring.draftBannerPeriod` | {{date}}-i alkalom | run of {{date}} |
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
- **PR 2, missed periods:**
  - `lib/recurring/run.test.ts` (update) — a 3-period gap records the 2 earlier
    periods as **`missed`** (not `skipped`) and creates 1 draft; the draft
    notification has no skipped text; a second notification with
    `referenceKey` `recurring-missed:<id>:<latest missed>`, the count and
    `href` `/invoices/recurring?missed=<id>`; no missed notification when
    nothing was missed; re-run the same day adds no row and no notification;
    result has `missed`.
  - `lib/recurring/missed.test.ts` — create: run → `created`, draft built by
    `buildDraftInvoice` (no fulfilment date, today's issue date), run linked,
    `occurrences_created` raised by the number created; **idempotency:** the
    same call twice creates one draft and the second returns the date in
    `alreadyHandled`; two interleaved calls create one draft; dismiss: run →
    `skipped`, no draft, count unchanged; a dismissed date cannot be created
    afterwards (`alreadyHandled`, no draft); unknown date → `not_missed`, nothing
    changed; **limit:** 3 requested with 2 remaining → `missed_exceeds_remaining`,
    `allowed: 2`, nothing changed; exactly reaching the count finishes the
    template (`finished`, `next_run_date` null); no limit when `max_occurrences`
    is null; partner missing → `partner_missing`, nothing changed; works on a
    paused template; `next_run_date` untouched otherwise.
  - `__tests__/api/invoices/recurring-missed.test.ts` — 401 without a session;
    **template of another billing account → 404**; 422 on a bad body (empty
    list, 25 dates, duplicate, bad date, bad action); 200 shapes for create
    and dismiss; error codes passed through with `allowed`; list and `[id]`
    GET return `missedPeriods` ascending and only for the caller's account.
  - `permissions.test.ts` — accountant may POST `…/missed`, viewer may not.
  - `lib/recurring/migration.test.ts` — no migration beyond `0019`; schema
    comment lists `missed`.
  - Component tests: badge only when `missedPeriods` is non-empty; chooser
    opens with **nothing selected** and both buttons disabled; counts in the
    button labels follow the selection; over-limit error disables create only;
    `remaining = 0` shows "Mind elvetése" only; success / already-handled
    banners; `?missed=<id>` opens the chooser; viewer sees no action buttons.
  - `parity.test.ts` stays green (new keys in hu + en,
    `recurringDraftBodySkipped` removed from both).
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
   draft banner, hook, remaining i18n, **missed periods** (cron records
   `missed`, second notification, `lib/recurring/missed.ts`, the `…/missed`
   route, badge + chooser; no migration), the composer / `resolveFulfillmentDate` /
   NAV XML / export changes that switch off the issue-date fallback for
   recurring-origin drafts, the `fulfillment_date_required` guard, the stale
   issue date handling, **and the `vercel.json` cron registration**. Stacked on
   PR 1. It touches the issue path and the teljesítés rule → **owner tax/legal
   sign-off before merge**; the cron is registered only with that sign-off.

## 10. Owner decisions and open defaults

Answered by the owner on **2026-12-06**:

1. **Catch-up — changed (2026-12-06).** Missed periods must not be skipped
   silently: the user is told and chooses which missed periods get a draft.
   *Interpretation built (correct it if wrong):* the latest due period is still
   created automatically; each earlier one is recorded as `missed` with no
   draft; the user gets a notification and a "Kimaradt alkalmak" badge, and
   per period either creates a draft (counts toward the occurrence count) or
   dismisses it (`skipped`). Nothing is pre-selected. See §2, §3.1, §3.2, §6.1.
   *Variants the owner may prefer instead:* (a) the latest period also waits
   for the user's choice — no automatic draft at all after an outage;
   (b) missed periods expire after some time. Neither is built.
2. **Count semantics — confirmed (2026-12-06).** "12 alkalom" = 12 drafts
   created; paused periods do not count. A draft created for a missed period
   counts; a dismissed one does not.
3. **Notification channel — confirmed (2026-12-06).** In-app only, no e-mail
   (also for the missed-periods notification).
4. **Document types — confirmed (2026-12-06).** v1 templates are normal
   invoices only; no díjbekérő.

Not yet answered — the spec's recommended default is built and stays
**"default pending owner sign-off"** (PR 2 is not merged and the cron is not
registered without it, see §0 and §9):

5. **Teljesítés date — default pending owner sign-off.** It must be entered by
   hand before a recurring-origin draft can be issued
   (`fulfillment_date_required` guard, §4). The system never derives it.
6. **Stale issue date — default pending owner sign-off.** A recurring-origin
   draft issued after its generation day gets `issue_date = today`; the due
   date moves with it (`payment_term_days`), §4.
7. **Editing content — default pending owner sign-off.** No inline line editor
   in v1; partner / lines change by re-snapshotting from another invoice or
   draft (`PATCH … sourceInvoiceId`).
