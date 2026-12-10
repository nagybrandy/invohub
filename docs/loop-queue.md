// docs/loop-queue.md
# InvoHub continuous completion loop queue

Base branch: `main`. Backlog is grouped by product phase (see `CLAUDE.md`
and `docs/product-roadmap.md`); within a phase, complete items top to
bottom unless a later note explicitly re-prioritizes. One backlog item = one
branch = one PR (see `.claude/skills/ship-slice/SKILL.md`).

Checkbox states: `[ ]` not started, `[x]` done, `[~] folyamatban
(claude/platform-overhaul)` actively being worked by a specific branch —
when you pick up a `[~]` item, check whether that branch already covers it
before starting a duplicate.

## Phase 0 — Stabilization

Cross-cutting hardening that doesn't belong to one feature phase. Do this
before or alongside Phase 1 items that depend on it.

- [~] folyamatban (slice/seed-demo-data-admin-endpoint-security-audit)
      Seed/demo data and admin-endpoint security audit — confirm
      `lib/seed/demo-data.ts` cannot run outside a demo context and that no
      seeded/admin account ships with a predictable or blank password
      reachable in production (`app/api/admin/**`, `lib/admin/service.ts`).
      Plan:
      `docs/plans/2026-09-14-seed-demo-data-admin-endpoint-security-audit.md`
- [x] Reminders cron reliability — confirm `app/api/cron`/`app/api/reminders`
      + `lib/reminders/process.ts` handle retries and partial failures, not
      just the happy path. Done (slice/reminders-cron-reliability): the run
      was all-or-nothing — one user whose data failed to load, or one send
      that threw instead of returning `{ok:false}`, aborted the whole
      nightly job and left every later user unprocessed until the next day.
      Failures are now isolated per user and per invoice, counted in a new
      `failed` field, and a send whose bookkeeping fails afterwards is
      reported with the duplicate risk spelled out (the mail is already
      delivered, so the next run would repeat it). The template is loaded
      once per user instead of once per invoice. The route answers 500 only
      when the run could not happen at all — per-item failures stay a 200
      with counts, so one permanently undeliverable address does not mark
      every nightly cron job as failed.
- [~] folyamatban (owner action: repository secrets)
      Auth E2E test user/fixture so authenticated Playwright specs can run
      (this unblocks the Phase 1 "create→preview→PDF E2E" item below).
      The local half is done and was already there: `e2e/web/fixtures/auth.ts`
      signs in once per worker, `scripts/create-test-user.mjs` seeds the
      account, TESTING.md documents both. The CI half was NOT:
      `.github/workflows/test.yml` passed only `CI: true`, so all **61**
      authenticated specs — every signed-in flow — skipped silently on every
      PR, and the green "Web E2E" check covered the unauthenticated specs
      alone (slice/auth-e2e-fixture-verification).
      Now: the workflow passes `E2E_TEST_EMAIL`, `E2E_TEST_PASSWORD`,
      `DATABASE_URL` (from `E2E_DATABASE_URL`) and `E2E_BETTER_AUTH_SECRET`
      through from repository secrets — inert while unset, since an empty
      string reads the same as "not configured" to the specs' own guard — and
      `e2e/reporters/auth-coverage.ts` prints the skipped count and writes it
      to the GitHub job summary, so the gap can no longer hide behind a green
      badge.
      **Remaining, and it is the owner's to do:** add those four secrets
      (pointing at a scratch database, never production) and run
      `npm run create-test-user` against it once. No code change follows.
- [x] Credential encryption audit across NAV, M2M, and API-key storage —
      confirm `lib/nav/credentials.ts`, `lib/m2m/credentials.ts`, and
      `lib/api-keys/crypto.ts` actually encrypt at rest (check the
      primitive, not just the file name) and never log a raw secret.
      Done (slice/credential-encryption-audit). What the primitives
      actually are:
      * **NAV** — real AES-256-GCM (`createCipheriv("aes-256-gcm")`), 96-bit
        random IV per value, full 128-bit auth tag (truncated tags
        rejected), keys from env only, versioned `gcm2:<kid>:…` format with
        key rotation and a re-encrypt script. Already covered by 20+ tests
        including tamper detection and "errors never contain the plaintext
        or the stored value".
      * **M2M** — env-only, never persisted, so there is nothing at rest to
        encrypt. The one real risk was the config error growing to echo the
        values; pinned by a new test that it names only the *missing*
        variables.
      * **API keys** — not encryption but the right primitive for the job:
        the secret is 32 random bytes and only its SHA-256 digest is
        stored. New tests assert the stored value is a 64-hex digest that
        contains no part of the secret, and that generation is unique.
      Logging: the only `console.*` in these paths is
      `lib/nav/auto-submit.ts:76`, which logs the error object, and NAV
      client errors are built from `errorCode`/`message` extracted from
      NAV's *response* — no request echo, so no `passwordHash` or
      `requestSignature` reaches a log or the `nav_submission.error_message`
      column. API responses go through `toPublicCompany()`, which replaces
      the three secret columns with booleans.
      Residual gap, tracked as its own item below: `verifySecretKey` still
      compares with `===` instead of `crypto.timingSafeEqual`.
- [x] Tax-audit export size/row limit — confirm `lib/export/tax-audit.ts`
      and its API route are scoped per-user and bounded, not an unbounded
      dump. Superseded (slice/tax-audit-data-export): the CSV export was
      removed; its replacement `lib/invoices/tax-audit-export/generate.ts`
      is session-scoped and capped at 5000 invoices per file.
- [x] i18n gap sweep — use `.claude/skills/i18n-sync/SKILL.md` to enumerate
      every screen still missing translation coverage and file the gaps as
      sub-items here once the sweep names them. Done
      (slice/i18n-gap-sweep), 2026-09-23. Two halves:
      * **Key parity: clean, and now CI-enforced.** hu.ts and en.ts had no
        missing key in either direction. `lib/i18n/locales/parity.test.ts`
        now fails the build on a one-sided key, a shape mismatch (object vs
        string), drifting `{{placeholders}}`, or an empty string — so the
        "both files in the same change" rule stops depending on reviewer
        memory.
      * **Hardcoded strings: 24 candidates, 3 real screen gaps, fixed
        here.** The sweep grepped `app/` and `components/` for Hungarian
        prose literals outside `t()`. The screen-level gaps were all
        placeholders: `onboarding.tsx` company name + address, and
        `settings/pdf.tsx` footer text — now `company.onboarding.*` /
        `settings.pdfScreen.footerTextPlaceholder` in both locales.
      Not gaps: the marketing/SEO copy (`app/index.tsx`, `app/blog/index.tsx`
      meta descriptions, `ProductShowcase` demo company names) is a
      deliberately Hungarian-only surface, and one hit was a false positive
      (a JSX comment in `LineItemRow.tsx`, which the line-comment filter
      doesn't catch — worth knowing if the sweep is re-run).
- [x] API routes answer with Hungarian prose instead of an error code, so
      the message can never follow the user's language — filed by the
      2026-09-23 i18n sweep, done the same day
      (slice/api-error-codes-i18n). Every one of the 16 messages across 9
      routes now answers with a stable `code` plus an English string for
      logs and for the public `app/api/v1/*` consumers, and the two screens
      that render them — `NavStatusCard` and the company settings NAV
      connection test — translate the code through
      `lib/nav/nav-error-i18n.ts` (the same split
      `lib/invoices/send-error-i18n.ts` already used for e-mail failures).
      An unknown code falls back to a generic translated key, so a newer
      server can never leave a raw string on screen.
      Two notes for whoever touches these next:
      * `app/api/v1/invoices/[id]/modify` answers with
        `code: "proformaNotStornoable"` even though the operation is
        helyesbítő, not storno. It reads like a copy-paste slip, but
        `docs/external-api.md` documents that exact code for the endpoint,
        so changing it would break a published contract — left alone
        deliberately.
      * The v1 routes keep English messages by design: they are the public
        API, and their consumers are not all Hungarian.
      * The sweep that filed this item only covered `app/` and
        `components/`, so it missed that five of these messages actually
        originate in `lib/nav/resolve-credentials.ts` — converted here too,
        since they flow straight into the same API responses. The rest of
        `lib/` has not been swept for Hungarian strings that reach a
        response; worth a look if this class of bug shows up again.
- [x] API key secret verification (`lib/api-keys/crypto.ts`'s
      `verifySecretKey`) compares hashes with plain `===` instead of
      `crypto.timingSafeEqual` — low practical risk since both sides are
      hashes compared over an HTTP round trip, but a real departure from
      constant-time comparison discipline in the `app/api/v1/*` auth path
      (2026-09-14 audit, security). Done
      (slice/api-key-timing-safe-compare): both digests are decoded to
      buffers and compared with `timingSafeEqual`. A stored hash of the
      wrong length — a truncated or corrupted row, or a non-hex value,
      which "hex" decoding turns into a short buffer — is rejected before
      the comparison, since `timingSafeEqual` throws on a length mismatch
      and a hash's length is not a secret.
- [x] Dashboard "Customer service" button (`app/(app)/dashboard/index.tsx`)
      has no `onPress` handler, unlike the neighboring incoming-invoices
      button — wire it to a support contact flow (mailto, chat widget,
      help page) or remove it until one exists (2026-09-14 audit,
      ux-desktop). Done: wired to a mailto flow
      (`lib/support/contact.ts`) gated on `EXPO_PUBLIC_SUPPORT_EMAIL`
      (`.env.example`) — hidden entirely, trigger included, while unset;
      reachable on mobile too (previously desktop-only); local toast on
      `Linking.openURL` failure. `PageHeader` gained an optional
      `overflowLabel` prop (defaults to "Továbbiak") so the trigger's
      a11y label is now `t("nav.more")` instead of a hardcoded Hungarian
      string. Plan:
      `docs/plans/2026-09-21-dashboard-customer-service-button-handler.md`
- [x] Dashboard "Bejövő számlák" button (`app/(app)/dashboard/index.tsx`)
      is mislabelled: it navigates to `routes.invoicesFiltered("unpaid")`,
      which is the *outgoing* unpaid list, while an incoming-invoice store
      already exists (`incomingInvoice` in `db/schema.ts`,
      `GET /api/nav/incoming`). Either build the real
      incoming-invoices screen and point the button at it, or relabel the
      button to what it actually opens (found 2026-09-21 while planning
      slice/dashboard-customer-service-button-handler). Done: removed the
      button — the "Kintlévőség" KPI card was already the same, correctly
      labelled, better-informed destination, so a relabel would have left
      a third control on one screen pointing at one list. Its only
      possible real data source, `fetchIncomingInvoices`
      (`lib/nav/client.ts`), is a hardcoded demo stub that contacts no NAV
      environment, so a screen on top of it would have shown fabricated
      supplier invoices as if real; `GET /api/nav/incoming?sync=true` is
      now gated behind `isDevSeedAllowed()` (404 when disallowed,
      `requireSession` still runs first) the same way
      `app/api/dev/seed+api.ts` already gates the demo seed, so it can no
      longer write invented rows into a production user's books. Nothing
      under `lib/nav/` was touched. See
      `docs/decisions/2026-09-21-no-incoming-invoice-screen-yet.md` and the
      new follow-up item below (Phase 3). Plan:
      `docs/plans/2026-09-21-incoming-invoices-dashboard-button.md`
- [x] NAV receipt-report cron has no retry and no backfill —
      `app/api/cron/nav-receipt-report+api.ts` only ever builds yesterday's
      `reportDate`, and a row left in `nav_receipt_submission` with a failed
      status is never re-sent, so one bad night silently loses that day's
      nyugta adatszolgáltatás. The obligation allows reporting until the end
      of the 3rd calendar day, so walk a bounded backfill window (missing or
      failed dates in the last 3 days) and make submission idempotent per
      (companyId, reportDate). Distinct from the reminders-cron item above.
      Done: the route is now auth + delegation only, calling
      `runDailyReceiptReports()` (`lib/nav-receipt/daily-report-run.ts`),
      which walks the last 3 Europe/Budapest calendar days oldest-first,
      retries a `failed` or stale (>= 15 min) `pending` row in place
      (`db.update`, `attemptCount` incremented, never a second row for the
      same `(companyId, reportDate)`), treats a fresh `pending` row as
      `in_flight`, always resolves a thrown NAV error to `failed` with the
      message (never leaves a row stuck `pending`), and bulk-flips
      `receipt.navSubmitted` for the day on a successful submission
      (`markReceiptsSubmittedForRange`, new in `lib/receipts/service.ts`).
      Day boundaries use the new pure `lib/dates/budapest.ts` helpers
      (Europe/Budapest calendar day, DST-correct) instead of the server's
      UTC day. Schema: additive `attempt_count` column + additive
      `(company_id, report_date)` index on `nav_receipt_submission`
      (`drizzle/0004_nav-receipt-report-cron-retry-backfill.sql`); no
      unique constraint (see plan). No change to NAV environment selection,
      demo exclusion, or `vercel.json`'s schedule. Plan:
      `docs/plans/2026-09-21-nav-receipt-report-cron-retry-backfill.md`
- [x] Manual receipt NAV submit uses the server's UTC day and marks only
      one receipt, while the nightly cron now uses the Europe/Budapest
      calendar day and marks the whole day — `app/api/receipts/[id]/submit-nav+api.ts`
      still calls `getDailyVatAggregation` (server-local day) and only sets
      `navSubmitted` on the single receipt being submitted, so a receipt
      issued right after local midnight can land under a different
      `reportDate` than the cron would use for it, and a manual submission
      does not flip the badge for the rest of that day's receipts the way
      the cron does. Align the manual route to `getVatAggregationForRange`
      + `budapestDayRange` and `markReceiptsSubmittedForRange`
      (`lib/receipts/service.ts`, `lib/dates/budapest.ts` — both already
      exist). Found while shipping
      `slice/nav-receipt-report-cron-retry-backfill` (2026-09-21); out of
      scope there per that slice's plan §10.2.
      Closed 2026-11-08 as obsolete: app/api/receipts/[id]/submit-nav+api.ts now uses receiptReportDate/budapestDayRange/getReceiptsByDateRange and markReceiptsSubmittedForRange (test mode); demo mode deliberately marks one receipt.
- [ ] No error tracking or cron-failure alerting exists —
      `@opentelemetry/api` is a dependency but is imported nowhere, and
      `app/api/health+api.ts` is a bare liveness probe. Both Vercel crons in
      `vercel.json` swallow per-company failures into a JSON body nobody
      reads. Add a minimal error reporter plus an owner-facing failure
      summary (notification or email) for `/api/reminders/run` and
      `/api/cron/nav-receipt-report`; the Phase 1 launch gate explicitly
      lists monitoring.
- [ ] Self-serve data export and account deletion are missing — there is no
      route under `app/api/` and no control in `app/(app)/settings/`, yet
      `lib/legal-content.ts` already promises adattörlés/adatexportálás in
      the ÁSZF and adatkezelési drafts. Ship a per-user export (invoices,
      clients, receipts, company data) and a deletion request flow that
      keeps legally retained documents while removing/anonymizing the rest.
      (needs tax/legal sign-off — the document retention period and what may
      be deleted vs. anonymized must come from the lawyer review, not from a
      guessed number)
      **Proposal PR open — needs owner + legal sign-off.** Data export already
      exists (Adatexport, `/export`). Proposal:
      `docs/decisions/2026-11-08-self-serve-account-deletion.md`; request flow
      is built but gated OFF (`ACCOUNT_DELETION_ENABLED`), closure not wired.
- [ ] Ship-loop review worktrees have no way to take authenticated
      Playwright/browser screenshots — the owner's production Neon
      `DATABASE_URL` (`.env`) exists only in the main checkout, and
      copying it into a review worktree to get a signed-in session would
      run review/test traffic against production credentials, which
      CLAUDE.md's DB rule argues against. Found while shipping
      `slice/incoming-invoices-dashboard-button` (2026-09-21): the ship
      report for that item relied on `tsc`/`test:unit` plus a source-level
      trace of `components/layout/PageHeader.tsx` instead of a live
      screenshot. Give review worktrees a non-production/test DB (seeded,
      throwaway) so `ux-reviewer`/`continuous-audit` can capture real
      screenshots without touching prod credentials.
- [x] AI assistant, slice 1 "Alapok" (owner request 2026-12-03; plan
      `docs/plans/2026-12-03-ai-assistant-and-company-data.md` on
      `origin/docs/ai-assistant-plan`) — additive tables
      (`assistant_conversation|message|pending_action|action`, migration
      `0016`), `lib/assistant/openai-client.ts` (fetch, `store:false`,
      timeout, token cap), read-only tool registry (`list_invoices`,
      `unpaid_summary`, `find_partner`, `lookup_company`), `POST/GET
      /api/assistant/chat` (single JSON response; session, per-account rate
      limit, daily token budget, `ASSISTANT_ENABLED` +
      `ASSISTANT_ALLOWED_ACCOUNTS`, off when unset), and the Főoldal
      "Mit szeretnél csinálni?" bar + panel, rendered only when enabled.
      Registry has no write/draft/confirm tool; a test proves injected
      tool output cannot trigger one. **Not live until the owner sets the
      env vars and a lawyer/DPO signs off the OpenAI data-processor step
      (plan §3).** Next: slice 2 (drafts).
- [x] AI assistant, slice 2 "Piszkozatok" (branch `feat/assistant-drafts`,
      stacked on slice 1) — draft-level tools `create_invoice_draft`
      (invoice / díjbekérő / előlegszámla) and `update_invoice_draft`, both
      through `createInvoiceFromPayload` / `updateDraftInvoiceFromPayload`;
      read tool `find_product`; asks back via `needs_info` / `needs_choice`;
      server-built `ChoiceCard` and draft card (opens the composer).
      Registry allows only levels read + draft; tools accept no status,
      numbering, VAT category, exemption or NAV fields. No migration.
      Not done: nyugta draft (receipts have no draft state, only
      `createReceipt` = issued) and partner creation (no draft state; a
      write-level action, slice 4).
- [x] AI assistant, slice 3 "Megerősítéses műveletek" (branch
      `feat/assistant-confirm`, stacked on slice 2) — **NAV-gated: needs
      owner sign-off before merge.** Confirm-level tools `issue_invoice`,
      `send_invoice_email`, `storno_invoice`, `mark_invoice_paid`,
      `create_receipt` only PREPARE an `assistant_pending_action` (resolved
      input + content hash over input and the target's state, 10 min expiry)
      and return a confirm card; `POST /api/assistant/confirm` (the user's
      click) re-checks ownership/expiry/hash, claims atomically (single use)
      and runs the existing service (finalizeInvoice + auto-submit,
      sendInvoiceNotificationEmail, performStorno, markInvoicePaid,
      createReceipt). No new NAV path; no NAV production in tests. Also:
      `get_invoice` read tool, 3 draft + 3 confirm calls per turn, and the
      draft tool now asks for a missing due date. No migration.

## Phase 1 — Core invoicing, NAV-compliant

### Prioritás (owner, 2026-09-14) — feature-first order for the dev-loop

- [~] needs sign-off (PR #129) **Végszámla (final invoice) that deducts
  előlegszámla(s).** `slice/final-invoice-advance-deduction` branch
  `feat/final-invoice-advance-deduction`: deduction lines linked to the
  advance (`invoice_line_item.advance_*`, migration 0016), double-deduction
  block, NAV `advanceData/advancePaymentData`, document totals, composer offer.
  **NAV/tax-gated** — owner must confirm the NAV 3.0 element usage and the
  Áfa tv. assumptions listed in the PR before merge.

The app's own functions and UX come first; audits, tooling and "confirm
that" items wait. Build in this order (each maps to an unchecked item below):

**Found 2026-12-05 (video-script audit), NAV/tax-gated — needs sign-off:**
- [ ] **Receipt numbers can collide or skip.** `lib/receipts/numbers.ts`
  computes max+1 in app code from the rows it was given. The `receipt` table
  has no unique constraint on the number (`db/schema.ts`), so two concurrent
  issues can get the same `NYG-YYYY-NNN`. The year also comes from the
  server clock (UTC on Vercel), not Europe/Budapest, so receipts issued
  between 00:00 and 01:00 on 1 January get the old year.
  Fix: allocate the number in a transaction (counter row or `FOR UPDATE`),
  add a unique index per account and number (additive, after a duplicate
  check on production data), and use the Budapest date helpers. Add tests
  for concurrent issue and the New Year boundary.

**Found 2026-09-22 while shipping the PDF redesign + full v1 API — take the
first one next, ahead of everything below:**
- [x] **A finalized invoice can be deleted through the internal API.**
  Done in two halves: the server refuses non-drafts with 409 (`b0f6062`);
  the list stopped offering "Törlés" on numbered rows and reports a
  failed delete (PR #64, 2026-09-28).
  `app/api/invoices/[id]+api.ts`'s DELETE calls `deleteInvoiceById`
  (lib/invoices/service.ts), which has no status guard — the UI hides the
  button on finalized documents, but any signed-in session can DELETE a
  numbered számla directly, breaking continuous numbering (a finalized
  document must be cancelled with a sztornó, never removed). Route it
  through `deleteDraftInvoiceById` (added for the v1 API — returns
  not_found / not_draft / deleted) and return 409 for a non-draft; add a
  route test. Same check for any bulk-delete path if one exists.
- [x] **Decide the v1 `POST /api/v1/invoices` `sendEmail` default** (owner
  decision — 2026-09-22: default is now `false`; explicit `true` still
  finalizes + sends. Shipped on slice/nav-submission-and-xml-fixes). It defaults to `true`, and `sendInvoiceNotificationEmail`
  finalizes a draft before emailing it — so a plain "create draft" call
  silently assigns a number, flips it to sent and emails the customer.
  That breaks the documented create → finalize → send flow unless the
  caller remembers `sendEmail: false`. There are no external API users
  yet, so flipping the default to `false` is free now and a breaking
  change later. Currently documented in docs/external-api.md §5.2.
- [ ] v1 rate limiting (`requireApiKeyForV1`, lib/api/rate-limit.ts) is an
  in-memory counter per serverless instance, not a global limit per API
  key — acceptable as a baseline, but a shared store is needed before
  the limit is relied on.
**New owner feedback (2026-09-16) — take this next, ahead of everything
below** — owner: "a pdf sokkal rosszabbul néz ki mint a html számla, javítsd,
és legyen ott a rendes invohubos logó" (the PDF looks much worse than the
HTML invoice — fix it, and put the real InvoHub logo in it). Confirmed by
directly rendering `buildSamplePreviewInvoice()` through both
`generateInvoicePreviewHtml` and `generateInvoicePdf` (no company set) and
comparing screenshots — this is not a matter of taste, there are concrete
bugs:
- [x] **Hungarian ő/ű render as ö/ü in the PDF** — fixed on
  `slice/pdf-embed-font-fix-ounk-umlaut`. Embedded a real Latin-Extended-A
  TrueType font (Noto Sans Regular + Bold, SIL OFL 1.1,
  `assets/fonts/pdf/`, provenance in that dir's `README.md`) via a new
  `lib/invoices/pdf-fonts.ts` (`registerDocumentFonts`/`documentFontNames`,
  registered under the non-standard names `InvoHubSans`/`InvoHubSans-Bold`
  — registering under a base-14 name like `"Helvetica"` silently falls back
  to pdfkit's built-in WinAnsi font instead of embedding the TTF, verified
  and locked in by a dedicated test). `generate-pdf.ts` and
  `pdf-layout.ts` now resolve every `doc.font(...)` call through those
  names instead of a hard-coded `"Helvetica"`/`"Helvetica-Bold"`; the old
  `toWinAnsiSafe` transliteration (`document-labels.ts`, unchanged) now
  runs only on the fallback path (font files unresolvable), logging one
  explicit `console.error` and still rendering rather than throwing.
  `scripts/prepare-server-pdf-deps.mjs` vendors the TTFs into
  `dist/server/assets/pdf-fonts/` (exits non-zero if the source files are
  missing) and `scripts/verify-pdf-vendor.mjs` fails the build unless the
  vendored runtime can actually register and embed the bundled TTF
  (asserts an `EmbeddedFont`, a `%PDF` buffer, and a `FontFile2` stream) —
  so a Vercel bundling regression fails the deploy instead of silently
  shipping mis-rendered Hungarian. New tests: `lib/invoices/pdf-fonts.test.ts`
  (real pdfkit — embedded names are non-base-14, `doc._font` is an
  `EmbeddedFont` not a `StandardFont`, the five line-item header labels fit
  their columns at every `fontScale`, fallback shape when unresolvable),
  `lib/invoices/generate-pdf.test.ts` (embedded path draws ő/ű unmodified
  and never a hard-coded Helvetica name; fallback path keeps the old
  transliteration and logs once), `lib/invoices/generate-pdf.integration.test.ts`
  (real pdfkit end to end on `buildSamplePreviewInvoice()` — `%PDF` +
  `FontFile2`). Also fixed a pre-existing test-infra bug surfaced while
  writing these: `jest-expo`'s preset installs a `TextDecoder` shim that
  only supports `"utf-8"` (for React Server Components), which made any
  test importing real `pdfkit` (→ `fontkit`) throw `Unknown encoding:
  ascii` regardless of `@jest-environment` — `jest.setup.ts` now restores
  Node's own `TextDecoder` after that shim runs, for every test file.
  `npx tsc --noEmit` and `npm run test:unit` green (200 suites / 1128 tests).
  Manual check: rendered `buildSamplePreviewInvoice()` via
  `generateInvoicePdf` with and without a `company` (client name
  `Kőfaragó Kft.` on the with-company case), `pdftoppm -png` and
  `pdftotext` both confirm correct ő/ű throughout (Kőfaragó, Vevő,
  Mennyiség, ÁFA, Fizetendő, Köszönjük, előnézetéhez) — no transliteration
  anywhere. Not tax/legal-gated (document rendering/typography only, per
  the backlog item's own risk call below) — normal Ship-phase auto-merge
  applies once green.
  Plan: `docs/plans/2026-09-16-pdf-embed-font-fix-ounk-umlaut.md`
- [x] **No real InvoHub brand mark anywhere in the PDF** — only the issuing
  company's own logo (`company.logoUrl`) or, when that's unset, a plain
  colored initials badge (`drawLogoBadge` in `lib/invoices/pdf-layout.ts`).
  The HTML preview at least has a text-only "Készült az InvoHub-bal ·
  invohub.hu" footer line (`preview-html.ts`); the PDF has no InvoHub
  branding at all — no wordmark, no mark, not even that footer text in the
  sample render. Add the actual InvoHub mark (`components/marketing/
  brand-mark-geometry.ts`'s `BRAND_MARK_DEFAULT` geometry, rendered as a
  small vector/raster asset pdfkit can draw — do not just retype the brand
  colors) to a footer/branding strip, matching the "Készült az InvoHub-bal"
  text treatment already in the HTML version.
  **Shipped 2026-09-16** on `slice/pdf-invohub-brand-mark` — draws the real
  mark natively with pdfkit vector calls (no raster/SVG asset), reading
  `BRAND_MARK_GEOMETRY[BRAND_MARK_DEFAULT]` and `landingColors.navy` /
  `.cornflower` directly (no retyped paths or colors — new
  `lib/invoices/pdf-brand-mark.ts`: `drawBrandMark` + `drawBrandLockup`, at
  `BRAND_MARK_PDF_SIZE = 18`pt). The footer strip (hairline rule, issuer's
  own `template.footerText` left, InvoHub mark + "Készült az InvoHub-bal ·
  invohub.hu" lockup right, centred when there's no issuer footer text) now
  draws on **every** buffered page via `doc.bufferedPageRange()` /
  `switchToPage` / `flushPages`, replacing the old single-page
  `contentBottom(doc, 0) + 8` call that drew 8pt below the bottom margin.
  `lib/invoices/pdf-layout.ts` gained `FOOTER_BAND_HEIGHT` (=36, was a bare
  literal) and `footerBandTop(doc)`, asserted equal to `contentBottom(doc)`
  so the footer band is exactly the band content already reserves — cannot
  collide with a mandatory Áfa tv. 169. § field by construction. HTML
  preview parity: new `components/marketing/brand-mark-svg.ts`
  (`brandMarkSvg()`, a pure string serializer, no React) inlines the same
  geometry as an `<svg viewBox="0 0 48 48" role="img" aria-label="InvoHub">`
  into `preview-html.ts`'s `.footer` div, next to the same `labels.footer`
  text — both renderings now read `BRAND_MARK_GEOMETRY[BRAND_MARK_DEFAULT]`
  directly, so switching that one constant would change both with no other
  edit (tested). New tests: `lib/invoices/pdf-brand-mark.test.ts` (fake
  recording doc — every frame/flow shape issued and deep-equal to the
  imported geometry; frame drawn in the given ink and flow in the given
  accent; a stroked shape is stroked at its `lineWidth` and never filled,
  an unstroked shape is filled and never stroked, round cap/join set with a
  per-shape override honored; save/restore balanced and colors reset
  afterwards); `components/marketing/brand-mark-svg.test.ts`;
  `lib/invoices/pdf-layout.test.ts` (the `footerBandTop`/`contentBottom`
  invariant); `lib/invoices/generate-pdf.test.ts` (attribution text drawn
  from `documentLabels()` not hard-coded; issuer `footerText` still drawn
  in the same band; footer drawn twice with a stubbed 2-page
  `bufferedPageRange`; every footer draw's `y` at or above the bottom
  margin; the mark's fill colors are exactly `landingColors.navy` /
  `.cornflower` with a template `accentColor` that can't be confused for
  either); `lib/invoices/generate-pdf.integration.test.ts` (extended —
  real pdfkit, the mark's arc/"A" path commands render without throwing,
  with and without a `company`); `lib/invoices/preview-html.test.ts`
  (extended — inline SVG present with the geometry's own `d` strings,
  `role="img"`/`aria-label="InvoHub"`, wraps inside the existing
  `@media (max-width: 560px)` block). `npx tsc --noEmit` and
  `npm run test:unit` green (202 suites / 1155 tests). Manual check (AC15):
  rendered `buildSamplePreviewInvoice()` via `generateInvoicePdf` with and
  without a `company`, `pdftoppm -png -r 150` — mark crisp and legible at
  18pt in navy/cornflower, footer strip sits clearly above the bottom
  margin with whitespace to spare, issuer footer (left) and InvoHub lockup
  (right) don't collide, and a synthetic 40-line-item invoice confirmed the
  strip repeats correctly on both pages of a 2-page document. **Side
  effect, not claimed as fixing item 3 below**: `buildSamplePreviewInvoice()`
  now renders as **1 page** instead of 2 for both the with- and
  without-company cases (was 2/2 before this slice, measured directly
  against the pre-slice code) — see the note added to item 3. Not
  tax/legal-gated (document rendering/typography only — no `lib/tax/`,
  `lib/nav/` production behaviour, `lib/m2m/`, schema, or compliance-copy
  surface touched) — normal Ship-phase auto-merge applies once green.
  Plan: `docs/plans/2026-09-16-pdf-invohub-brand-mark.md`
- [x] **Broken pagination wastes an entire page** — with the *default*
  template (short footer text "Köszönjük a bizalmat!", two line items,
  short notes), the PDF still spills onto a near-blank second page just to
  show that one footer line. Something in `contentBottom`/`ensureSpace`
  (`lib/invoices/pdf-layout.ts`) or the footer-placement logic in
  `generate-pdf.ts` (~line 336) is reserving/measuring space wrong. Fix so
  a normal 1-2 item invoice fits on one page.
  **Observation (2026-09-16, from `slice/pdf-invohub-brand-mark`, not
  fixed here per that slice's plan §9)**: replacing the old footer draw
  (`contentBottom(doc, 0) + 8` — 8pt *below* the bottom margin, drawn only
  on whichever page happened to be current) with a correct
  `footerBandTop`-anchored, buffered-pages footer pass made
  `buildSamplePreviewInvoice()` render as 1 page instead of 2, both with
  and without a `company` — measured directly (pre-slice: 2/2, post-slice:
  1/1). That's consistent with the misplaced footer call having been the
  trigger for the near-blank second page described here, but the next pass
  on this item should still verify `ensureSpace`/`contentBottom` for real
  (e.g. an invoice with enough line items to *genuinely* need a second
  page, or a template with a long custom `footerText`/`notes`) rather than
  assume the root cause is fully resolved — this item is left unchecked
  intentionally.
  **Planned 2026-09-16 (Opus).** That verification was done, and three real
  defects remain underneath the fixed symptom, each reproduced against
  `ac736d6` and rendered to PNG with `pdftoppm`: (a) content prints *through*
  the footer strip — the doc is created with `margin: 48` so pdfkit's own
  `doc.text()` auto-pagination breaks 36pt *below* the band `ensureSpace`
  reserves (seen with a 16-item invoice + long `notes`); (b) `drawTotalLine`
  returns a *fixed* `y + fontSize + 6` while drawing "Fizetendő összesen:"
  into an 80pt column, so the wrapped second line overprints the next block
  (seen on an ÁFA-exempt invoice, colliding with "Alanyi adómentes …");
  (c) the reserves are magic numbers (`90` for totals vs ~68pt measured;
  `20 + reasons*14` ignoring wrapping; `48` for a notes block of arbitrary
  height) and `ensureSpace` has no "already at the top of a page" guard — a
  24-item invoice pushes totals+notes to page 2 with ~77pt free on page 1.
  Also in scope: repeated table headers + a "folytatás" caption on
  continuation pages (a 40-item invoice's page 2 has bare rows and no column
  labels today) and an "n/m. oldal" page indicator in the footer band.
  Risk `none` (document rendering/typography only — no `lib/tax/`,
  `lib/nav/` production, `lib/m2m/`, schema, or compliance copy).
  Plan: `docs/plans/2026-09-16-pdf-broken-pagination-blank-page.md`
  **Fixed (2026-09-16, `slice/pdf-broken-pagination-blank-page`)**: folded
  the reserved footer band into the document's own bottom margin
  (`CONTENT_MARGIN_BOTTOM = PAGE_MARGIN + FOOTER_BAND_HEIGHT = 84`) so
  pdfkit's own auto-pagination and `ensureSpace()`/`contentBottom()` break
  at the same line by construction; gave `ensureSpace()` a "never reopen a
  page you're already standing at the top of" guard; replaced the fixed
  90pt totals reserve and the fixed-advance `drawTotalLine()` with measured
  geometry (`totalsColumns()`), so "Fizetendő összesen:" never wraps and no
  longer overlaps the next block; measured (not fixed) reserves for the
  exemption-reason and notes blocks; added a repeated table header + a
  "`<invoiceNumber>` · folytatás" caption on continuation pages, and a
  "{{page}}/{{total}}. oldal" footer indicator on multi-page documents.
  Measured page counts: `buildSamplePreviewInvoice()` — pre-slice 2/2
  (with/without company), post-slice **1/1**, now locked by a real-pdfkit
  regression test (`BASELINE_PAGE_COUNT` tightened from `<= 2` to `=== 1`).
  A 16-item invoice with a ~2000-char `notes` value and a 40-line-item
  invoice both verified (via `pdftoppm` PNG render) to never print content
  over the footer strip on any page, and the 40-item invoice correctly
  repeats the column header + draws the folytatás caption on its
  continuation page. Plan:
  `docs/plans/2026-09-16-pdf-broken-pagination-blank-page.md`.
- [x] **Ship-review follow-up (low, `slice/pdf-broken-pagination-blank-page`,
  2026-09-16)** — `lib/invoices/generate-pdf.test.ts` line 489 claims the
  empty-`footerText` centred-lockup branch (`drawFooterOnCurrentPage`,
  align:"center") "is covered elsewhere," but no such test exists anywhere
  in the repo; the other `footerText:""` occurrences
  (`build-pdf-context.test.ts`, `preview-html.test.ts`,
  `usePdfTemplate.test.tsx`) test unrelated code. The branch itself is
  unchanged from `main` (confirmed via diff), so this is a stale/incorrect
  test-coverage comment, not a functional regression. Either add a test
  asserting `drawBrandLockup` is called with `align:"center"` and no
  left/right footer text when `template.footerText === ""`, or reword the
  comment to say the branch is unmodified from `main`.
- [x] **Ship-review follow-up (low, `slice/pdf-broken-pagination-blank-page`,
  2026-09-16)** — the notes-only continuation page (e.g. page 2 of a
  16-item + ~2000-char-notes invoice) has no invoice-number/context
  heading: page 1 shows the table/totals/"Megjegyzés:" label plus the
  footer "1/2. oldal", but page 2 is bare continued paragraph text with
  only "2/2. oldal" in the footer — no "folytatás" banner, no repeated
  "Megjegyzés:" label. `drawContinuationCaption` (`generate-pdf.ts`, ~lines
  351-369) is wired only into the line-item loop, not the notes block
  (~lines 495-520). Matches AC11 as written (scoped to line-item pages), so
  not an AC violation — optional follow-up: draw the same
  "`<invoiceNumber>` · folytatás" banner (or a lighter "Megjegyzés
  (folytatás)" variant) at the top of a notes-only continuation page.
  **Fixed** (`slice/pdf-notes-continuation-page-caption`, 2026-09-21) — the
  notes body's `doc.text(invoice.notes, …)` call in `generate-pdf.ts` now
  attaches a `pageAdded` listener scoped to just that draw (detached in a
  `finally`, guarded against re-entrancy). pdfkit fires `pageAdded` for its
  own internal auto-pagination *before* the line wrapper resumes emitting
  text on the new page, so the listener draws the same
  "`<invoiceNumber>` · folytatás" banner the line-item continuation pages
  already get, plus a repeated "`<notesLabel>` (folytatás):" section label
  (new i18n key `invoices.document.sectionContinued`, hu + en), then hands
  the wrapper back the exact font/size/fill (`#444444`) it had. Verified: a
  notes-only continuation page now reads
  "INV-2026-LONGNOTES · folytatás" / "Megjegyzés (folytatás):" at its top
  margin, with the body resuming below in the same colour/size as page 1;
  the empty-notes and single-page cases draw nothing new; no
  `pageAdded` listener survives `generateInvoicePdf()` returning.
  `npx tsc --noEmit` and `npm run test:unit` are green (213 suites, 1350
  tests).
- [x] **Ship-review follow-up (low, `slice/pdf-broken-pagination-blank-page`,
  2026-09-16)** — no note needed for app-level action: this slice only
  touched `lib/invoices/{generate-pdf.ts,pdf-layout.ts,*.test.ts}` and
  `lib/i18n/locales/`, no `app/` or `components/` screens, so the standard
  Playwright screen-viewport audit doesn't apply here. Future ux-reviewer
  passes on backend-only PDF-generation slices like this should skip or
  rescope the screen-viewport audit rather than flag its absence.
      Closed 2026-11-08 as obsolete: informational reviewer-process note with no action; the slice shipped.
- [x] **General layout gap vs. the HTML preview** — the PDF's content area
  is sparse (lots of empty vertical space, thin single-column line-item
  table, no card/section framing) next to the HTML preview's denser,
  card-based, visually finished layout. Doesn't need to be pixel-identical
  (pdfkit isn't CSS), but should read as the same product/brand — reference
  `preview-html.ts`'s section structure (VEVŐ card, line-item table styling,
  totals block) for what "finished" looks like here.
Acceptance: render `buildSamplePreviewInvoice()` (both with and without a
`company`) through `generateInvoicePdf`, convert to PNG (`pdftoppm`, already
available locally) and visually confirm: correct ő/ű glyphs throughout, the
InvoHub mark visible, single-page output for the default template, and a
layout that doesn't look like a placeholder next to the HTML preview. Not
tax/legal-gated (this is document rendering/typography, not NAV/tax logic
or compliance copy) — normal Ship-phase auto-merge applies once green.
      **PR opened 2026-09-16** (`slice/pdf-layout-general-improvement`,
      commit `b2a250f`) — not merged, pending review sign-off. `npx tsc
      --noEmit` and `npm run test:unit` (202 suites / 1210 tests) are green
      on the branch; a manual `pdftoppm` render of the sample invoice with
      and without a company confirms the tinted party cards, filled table
      header with a Nettó column, per-row hairlines and the framed/
      emphasised totals block all render correctly on one page. No new
      low-severity findings. One operational note: the fix-round commit
      briefly landed on a differently-named branch
      (`fixround2-pdf-layout-general-improvement`) because
      `slice/pdf-layout-general-improvement` was already checked out in a
      stale worktree; reconciled by fast-forwarding that worktree's branch
      to the fix commit (clean fast-forward, nothing lost) before pushing
      and opening the PR. See
      `docs/audits/loop/2026-09-16-pdf-layout-general-improvement/REPORT.md`.

**New owner feedback (2026-09-15, take next once the in-flight Díjbekérő
slice ships)** — direct visual complaints, not yet triaged into concrete
acceptance criteria; the next Plan pass should look at these with fresh
screenshots before writing a fix plan:
- [x] "a timeline csúnya" — the invoice-detail status timeline
  (`components/invoices/InvoiceTimeline.tsx`, placed above the document
  preview per D6) looks bad. **Fixed 2026-09-15** on
  `slice/invoice-timeline-visual-fix` — no interactive screenshot tool was
  available in this environment, so this was diagnosed by reading the
  className structure against `lib/invoices/status-visuals.ts` and
  `components/invoices/composer/ComposerStepper.tsx` (the app's other
  stepper) rather than from a fresh screenshot; **a human visual check at
  1440px/375px across draft/sent/overdue/paid/cancelled is still
  recommended before the next deploy**, since no image was actually
  rendered. Two confirmed structural bugs found and fixed:
  (1) the "current" step (e.g. an on-time sent invoice's "due" step) was
  styled with `border-destructive`/`text-destructive` — the same red/error
  color the app reserves for a genuine problem (`STATUS_VISUALS.overdue`).
  Every normal sent-but-not-yet-due invoice therefore showed an alarming
  red step for no reason. Destructive styling is now applied only when the
  due step is actually overdue (`isOverdue()`); the plain "current" state
  now uses `border-primary`/`text-primary`, matching
  `STATUS_VISUALS.sent` and `ComposerStepper`'s `bg-primary` "current step"
  treatment. (2) the steps row used `flex-wrap` with a `min-w-[140px]` per
  step, which wraps onto two rows at 375px (2+2) — the leading connector
  line of the wrapped-down third step then dangles with nothing above it
  to connect to, since the connector's color/position assumes a single
  row. Removed the wrap/min-width so the row stays a single line at any
  width (labels/dates wrap internally instead). Also made the connector
  line into the *active* step read as "reached" (primary) rather than grey,
  so the progress line doesn't visually stop one step short of the
  highlighted node. New tests in `InvoiceTimeline.test.tsx` assert the
  current/overdue color split, the connector fill, and the non-wrapping
  container class. `npm run typecheck` and `npm run test:unit` green (197
  suites / 1109 tests).
- [x] "a számla aloldalakon a gombok csúnyán helyezkednek el" — button
  layout on invoice sub-pages is poor. **Fixed 2026-09-15** on
  `slice/invoice-subpage-button-layout` — again, no interactive
  screenshot tool was available, so this was diagnosed structurally from
  the className/JSX tree, cross-checked against `components/layout/
  PageHeader.tsx` (the app's own established primary/secondary/overflow
  action-row pattern) and every other icon-in-`Button` call site; **a
  human visual check at 1440px/375px is still recommended** before the
  next deploy. Findings, scoped to `/invoices/[id]` (detail):
  `components/layout/DangerZone.tsx` and `components/layout/
  OverflowMenu.tsx` were already fine (consistent sizing, proper
  destructive-last ordering, sane wrap behavior) — the actual bug was one
  level up, in `components/invoices/InvoiceMoneyHeader.tsx`'s action
  slot, used only by the detail screen: primaryAction (a full default-size
  `Button`) and secondaryAction (a `size="sm"` mark-paid `Button` +
  `OverflowMenu` trigger) were stacked in a `VStack items-end` column —
  two visually different-weight rows crammed together instead of one
  coherent row, and on narrow screens the outer `HStack`'s
  `justify-between` + `flex-wrap` left that column at its own intrinsic
  (left-pinned) width once it wrapped onto its own line below the money
  block, instead of spanning full-width and staying right-aligned.
  Replaced it with a single horizontal, wrapping `HStack` (`w-full
  flex-wrap items-center justify-end gap-2 md:w-auto`) — matching
  `PageHeader`'s own action-row convention exactly instead of inventing a
  second one — with the secondary/overflow items first and the solid
  primary action last/rightmost. Also fixed the mark-paid button's
  `CheckCircle2` icon, the only icon-in-a-`Button` in the codebase with no
  explicit theme color (every other one — dashboard's `Inbox`,
  `M2mDemoCard`'s `RefreshCw`, the composer's `ChevronUp`/`Down` — passes
  `color` from `useIconColors()` or a variant-matched literal); it now
  gets `icons.foreground`. `/invoices/[id]/edit` renders the same shared
  `InvoiceComposer` as invoice creation — its own header/footer action
  rows (desktop top bar, mobile sticky footer, and `ComposerStepper`) were
  reviewed and are already consistent (matching sizes, sane wrap,
  destructive/current color split already correct), so left unchanged.
  New/updated tests: `InvoiceMoneyHeader.test.tsx` (single-row action
  layout, no-actions case), `__tests__/screens/invoice-detail.test.tsx`
  (icon color present). `npm run typecheck` and `npm run test:unit` green
  (197 suites / 1112 tests).

0. [x] **App UX/UI overhaul (desktop first, then mobile)** — owner, 2026-09-14
   evening: "the app has a lot of UX/UI problems on desktop: invoice creation
   is complicated, it's hard to see what is where, the in-app menu isn't
   clear, and it isn't pretty — fix these first." Handled as a dedicated
   multi-track workflow (`.claude/workflows/app-ux-overhaul.js`), not as one
   slice: information architecture + app shell/menu, invoice creation
   redesign, list/detail/dashboard polish, visual system. Items 1, 7 and 8
   below are absorbed by it. **Shipped 2026-09-15** — see
   `docs/audits/ux-overhaul-2026-09-14/REPORT.md` for what changed per
   track, screenshots, and what's still open.
1. [x] Invoice creation flow: step/accordion flow on mobile, fewer fields before
   line items (`app/(app)/invoices/new.tsx`) — absorbed by item 0. **Shipped**
   — shared 3-step composer (Partner → Tételek → Ellenőrzés & küldés, one
   step at a time on mobile) in `components/invoices/composer/`.
2. [x] **Invoice document preview/PDF is English and unbranded**
   (`lib/invoices/preview-html.ts`) — inserted here 2026-09-15 per the UX
   overhaul audit's explicit recommendation ("Ajánlott a következő
   queue-tétel legyen"): the sticky composer preview and the finalized
   invoice's "Előnézet" both render "DRAFT", "Status: unpaid", "Bill to:",
   "Description/Qty/Unit/VAT/Total" with no InvoHub branding — this is the
   literal document a Hungarian customer receives. Hungarianize + brand it
   (navy/cornflower, InvoHub wordmark, Hungarian field labels, correct
   status text) to match the app's own new visual system.
   Plan: `docs/plans/2026-09-15-hungarianize-brand-invoice-preview-pdf.md`
   (risk: **tax-legal** — PR for human sign-off, no auto-ship)
   **Implemented 2026-09-15** on `slice/hungarianize-brand-invoice-preview-pdf`
   — `npx tsc --noEmit` clean, `npm run test:unit` green (188 suites/981
   tests). Two of the plan's own acceptance criteria are internally
   inconsistent as literally worded, so they're implemented against the
   *correct*, self-consistent reading instead of the literal string —
   flagged for the PR reviewer:
   (a) AC3 says `formatDocumentAmount(1234.5, "EUR") === "1 234,56 €"`, but
   1234.5 rounded to 2 decimals is 1234,50, not ,56 — implemented as
   `"1 234,50 €"` (verified against `Intl.NumberFormat("hu-HU")`).
   (b) AC15 lists literal `"Vevő"` / `"Fizetési határidő"` (containing ő)
   as required PDF `mockDrawnTexts` entries, which directly contradicts
   AC16 ("every string in mockDrawnTexts satisfies isWinAnsiSafe") since
   `isWinAnsiSafe` is false for any string containing ő/ű — implemented so
   *every* string reaching pdfkit, labels included, goes through
   `toWinAnsiSafe` (matching the plan's own prose: "on every string drawn
   into the PDF, labels and user data alike"), so the PDF draws `"Vevö"` /
   `"Fizetési határidö"`, not the literal AC15 spelling.
   **Reviewed and merged 2026-09-15 (owner sign-off).**
3. [x] (slice/non-huf-invoice-exchange-rate-nav-xml)
   **Non-HUF invoices: use `invoice.exchangeRate` for the HUF VAT base in the
   NAV XML and on the PDF** (`lib/nav/invoice-xml.ts`,
   `lib/invoices/build-pdf-context.ts`) — implemented: a new
   `lib/invoices/exchange-rate.ts` resolves/validates the rate and converts
   document-currency amounts to HUF (per line, then summed — never
   converting an already-summed total, so NAV's cross-sum check holds);
   `buildNavInvoiceXml` now emits the real `<exchangeRate>` and every
   `…HUF` element from it, and **throws** (no `navSubmission` row written,
   `client.manageInvoice` never called) for a non-HUF invoice with no usable
   rate instead of silently reporting a false HUF VAT base. The create path
   (`POST /api/invoices`, `POST /api/v1/invoices` via
   `create-from-payload.ts`) now actually persists the rate it collects, and
   the composer blocks save on a missing/invalid rate before it ever reaches
   the API. The EUR document (HTML preview + PDF) now shows the rate used
   and the VAT amount in forint next to the EUR VAT amount, wired into the
   already-Hungarianized/branded preview and PDF (`lib/invoices/
   document-labels.ts`'s new `exchangeRate` / `exchangeRateValue` /
   `vatInHuf` keys) rather than the plain-English placeholder this slice
   was written against — done as part of merging this slice with
   `slice/hungarianize-brand-invoice-preview-pdf` on 2026-09-15, since both
   touched the same renderer functions independently. All 16 plan
   acceptance criteria pass; `npx tsc --noEmit` and `npm run test:unit` are
   green.
   Plan: `docs/plans/2026-09-15-non-huf-invoice-exchange-rate-nav-xml.md`
   (risk: **tax-legal** — PR for human sign-off, no auto-ship; the plan's
   OQ-1/OQ-2/OQ-3 — which date's rate governs, whether the HUF VAT amount
   must round to whole forint, and the document wording — are open
   questions for that sign-off, not resolved in code)
   **Shipped 2026-09-15. Reviewed and merged 2026-09-15 (owner sign-off).**
4. [x] (slice/nav-xml-payment-method-date) **Shipped 2026-09-15**
   Payment method + payment date into the NAV XML (`paymentMethod`, `paidAt`)
   Plan: `docs/plans/2026-09-15-nav-xml-payment-method-date.md`
   (risk: **tax-legal** — PR for human sign-off, no auto-ship). Planning
   verified against the published `invoiceData.xsd`/`invoiceBase.xsd` that
   this item's `paidAt` premise is **wrong**: `paymentDate` is "Fizetési
   határidő" (the due date, which the builder already emits correctly), and
   OSA 3.0 has **no** element for the actual payment date — so `paidAt`
   stays out of the XML and the slice is really about `paymentMethod`
   (TRANSFER/CASH/CARD/OTHER) plus date-shape normalization. Merged into
   `main` together with priority #3's exchange-rate work on 2026-09-15;
   `<invoiceDetail>` now emits `currencyCode`, `exchangeRate`,
   `paymentMethod`, `paymentDate` in that verified schema order.
5. [~] folyamatban (slice/dijbekero-proforma-to-invoice-flow)
   Díjbekérő (proforma) → real flow: DBK number, "Számla készítése ebből"
   action that converts to a final invoice (`lib/invoices/numbering.ts`, detail screen)
   **Round 2.** The literal checkbox already shipped in PR #15
   (`slice/dijbekero-convert-to-invoice-impl`, merged 2026-09-15) —
   numbering, the pure build, the route and both entry points exist, and
   storno/helyesbítő are already refused on a díjbekérő at both the API and
   the detail screen. Planning verified that on `main` today. This round
   closes the four open ship-review findings filed against that merge (the
   double-convert race, the missing AC20 links-card test, the redundant
   nested `runAction("convert", …)`, and a cancelled prior conversion
   rendering identically to a live one) and adds the piece of real EV value
   the first round left out: a díjbekérő that has already been invoiced is
   indistinguishable from an open one in the list, so "which díjbekérők
   still need a számla?" cannot be answered without opening each one. The
   race fix is a **partial unique index** rather than a transaction —
   `db/index.ts` uses the Neon **HTTP** driver, which has no interactive
   transaction, so the DB itself has to arbitrate and the route maps the
   23505 violation onto the 409 path it already returns.
   Plan: `docs/plans/2026-09-18-dijbekero-proforma-to-invoice-flow.md`
   (risk: **schema** — one additive partial unique index; not tax/legal, so
   Ship may auto-merge when green, but see the plan §5 caveat: creating a
   unique index fails if the race has already produced a duplicate in
   production, and that is a human decision, not a force-push).
   The díjbekérő disclaimer ("nem számla, áfa levonására nem jogosít")
   stays out of scope and sign-off-gated, as in the 2026-09-15 plan.
6. [x] Partially-paid invoice past due date surfaces as overdue (status
   derivation) — **Shipped 2026-09-15** on
   `slice/dashboard-overdue-partially-paid`. See the matching detailed
   entry below (under "Remaining for the launch gate") for what was
   actually wrong and fixed.
7. [~] needs sign-off (PR) (slice/e-nyugta-nav-receipt-api)
   e-nyugta: real NAV eRECEIPT API (nav-gov-hu/eRECEIPT spec v1.3 / XSD
   1.1.1, test base https://bv-receipt-if.enyugta.nav.gov.hu/v1) behind
   demo/test modes — slice 1 of 3 (auth token + `/receipt/create` + the
   XSD-shaped payload rebuild). **PR opened 2026-09-18.**
   Plan (slice 1 of 3): `docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md`
   (risk: **tax-legal** — PR for human sign-off, no auto-ship). Supersedes
   the 2026-09-16 plan, which was never built. See the matching detailed
   entry under "Remaining for the launch gate" for what planning verified
   against the published spec/XSD.
   **2026-09-29: rebased onto `main` (PR #17).** `main` had meanwhile built
   the nightly runner (`lib/nav-receipt/daily-report-run.ts`) and the NAV
   credential hardening on the *old* client; both were ported onto the
   rebuilt one rather than dropped: per-currency reports (HUF only; non-HUF
   recorded as one blocked row per day), test environment only (a production
   company is refused — no verified production host), Budapest-day report
   dates everywhere, and the manual route no longer reports a day twice.
   Still tax-legal gated: needs the owner's sign-off before merge.
8. [x] Invoice-flow tap targets: inline pill buttons and the notification bell ≥44px
   — **Shipped** (`slice/invoice-flow-tap-targets-44px`). New
   `lib/ui/tap-target.ts` (`MIN_TAP_TARGET_PX`, `TAP_TARGET_MIN_H`,
   `TAP_TARGET_ICON_BOX`) is the single source of truth; a new
   `components/ui/choice-pill/` primitive (`ChoicePill`/`ChoicePillGroup`,
   deliberately composed with a plain template literal instead of
   `tva()`/twMerge so a caller's conflicting className can't strip the 44px
   floor) now backs `VatCategoryPicker`'s common/advanced/rate pills, the
   notification-bell 44×44 tap box + `hitSlop={8}` in `MobileAppHeader.tsx`
   (badge re-offset inside the box), `StepPartner`'s deadline/payment-method/
   currency pills, `DocumentTypeTabs`/`ScreenModeTabs`/`ComposerStepper`, and
   the new `components/invoices/InvoiceFilterChips.tsx` (extracted from
   `app/(app)/invoices/index.tsx`'s inline `FILTERS.map`, which also fixes
   the dead "Egyéb (n)" chip — it had no `onPress` and looked identical to a
   working filter; it's now a non-interactive, visually distinct element).
   Plan: `docs/plans/2026-09-18-invoice-flow-tap-targets-44px.md` (risk:
   **none** — no `lib/tax/`, NAV/M2M, tax figure, marketing copy, or schema
   change). Follow-up filed: `components/invoices/LineItemEditor.tsx` (dead
   code superseded by `composer/VatCategoryPicker.tsx` — the loop-queue's
   original file reference below was stale) still needs deleting; out of
   scope for this slice.
   Ship-review follow-ups (low severity, from the 2026-09-18 ship review of
   `slice/invoice-flow-tap-targets-44px`):
   - [ ] `components/ui/choice-pill/index.tsx`'s code comment claims the
     caller-className-after-base ordering "always wins" the 44px floor, but
     the test (`index.test.tsx`, "always renders min-h-11 and items-center,
     even when the caller passes a conflicting className") only asserts
     `className.trim().endsWith(TAP_TARGET_MIN_H)` — string order, not
     actual rendered/computed CSS cascade behavior (NativeWind on web
     resolves same-specificity utility conflicts via stylesheet rule order,
     not attribute string order). Soften the comment to describe what's
     actually guaranteed (string order + test coverage), and track a real
     computed-style/visual check (e.g. in the Playwright UX sweep) as the
     follow-up that verifies the assumption.
   - [x] `components/navigation/MobileAppHeader.tsx`'s new `hitSlop={8}` on
     the notification bell (required by this slice's AC9) now meets
     `LanguageSwitcher`'s pre-existing `hitSlop={8}` across their shared
     `HStack space="sm"` (8px) gap, creating a roughly 4px contested
     touch band at the boundary where RN's hit-test (not visual proximity)
     decides which control a tap there hits. Fix with an asymmetric
     hitSlop on the bell (exclude the side facing the switcher) or widen
     the gap between the two controls.
     **Shipped** (`slice/fix-notification-bell-language-switcher-hitslop-overlap`,
     plan `docs/plans/2026-09-21-fix-notification-bell-language-switcher-hitslop-overlap.md`,
     risk: none). New `hitSlopExcept()`/`touchOverlapPx()` in
     `lib/ui/tap-target.ts` trim slop only on sides facing a neighbour;
     the bell now excludes its right side. Planning found a worse,
     previously unreported defect from the same root cause one level
     down: inside `LanguageSwitcher`, the HU and EN pills sit on a 4px
     `gap-1` with `hitSlop={8}` each, so EN's touch rect covered the
     right 4px of the visibly-selected HU chip and won the reverse-order
     hit test — tapping the edge of "HU" silently switched the app to
     English. Fixed the same way, per-pill (first excludes right, last
     excludes left). No visual change, 44px floor preserved.
     - [ ] Ship-review follow-up (low, from the ship review of
       `slice/fix-notification-bell-language-switcher-hitslop-overlap`):
       this fix's branch is a single squashed commit (`git log
       main..slice/fix-notification-bell-language-switcher-hitslop-overlap`
       → one commit, `b82c8c6` "fix(header): trim hitSlop on sides
       facing a neighbour control") containing the new tests,
       implementation, and the loop-queue update together, so TDD
       red→green ordering can't be independently verified from git
       history. Re-verified: this reproduces, without a new self-note,
       the exact same caveat already recorded just below for the prior
       slice (`slice/invoice-flow-tap-targets-44px`) that this one is a
       follow-up to. Not a functional defect: `tsc --noEmit` is clean
       and `npm run test:unit` passes all 213 suites / 1344 tests,
       including the new `lib/ui/tap-target.test.ts`, the
       `LanguageSwitcher.test.tsx` touch-geometry describe block, and
       the `MobileAppHeader.test.tsx` AC9 hitSlop assertions, all of
       which independently verify the shipped behavior regardless of
       commit history. No action required to ship; if strict TDD
       provenance matters, future slices could preserve a red-commit
       checkpoint before squashing, or note test-first intent
       explicitly in the commit body (already partially done here via
       the descriptive commit message).
   - [ ] This slice's branch is a single squashed commit
     (`git log main..slice/invoice-flow-tap-targets-44px`), so TDD
     red→green test-first ordering (AGENTS.md §9) can't be independently
     confirmed from git history — only inferred from test specificity
     (e.g. the hostile-className cascade test, the `StepPartner`
     `exchangeRate` focusField describe block). Not blocking, but if
     test-first provenance needs to stay auditable, keep WIP/red-green
     commits on future slices or note the ordering explicitly in the PR
     description.
9. [x] Invoices empty-state CTA: replace "Load demo data" with "Első számla
   kiállítása" (demo seed stays behind the dev flag). **Shipped** — the
   `/invoices` empty state now actions straight to `routes.newInvoice`
   (`t("nav.newInvoice")`) instead of routing to Settings' demo-seed
   control.
10. [~] folyamatban — PR open (slice/backfill-non-huf-invoices-missing-exchange-rate)
    Backfill/surface non-HUF invoices with no `exchangeRate` — filed by item 3
    (`slice/non-huf-invoice-exchange-rate-nav-xml`): before that slice,
    `POST /api/invoices` silently dropped `body.exchangeRate` on create, so
    any EUR/non-HUF invoice created before the fix was saved with no rate.
    Such a row now can't be NAV-submitted (`buildNavInvoiceXml` correctly
    refuses instead of reporting a false HUF base) until it's edited to add
    one. **Built, not merged.** Not tax/legal/NAV-production gated, but this
    ship round wasn't green end-to-end, so Ship opened a PR for human review
    instead of auto-merging rather than force it through. Implemented: a
    pure `isMissingExchangeRate` predicate
    (`lib/invoices/exchange-rate.ts`) built on the existing
    `resolveExchangeRate`, so it can never drift from what the NAV XML
    builder refuses; a `needsExchangeRate` filter threaded through
    `lib/invoices/list-query.ts`, the exported `buildInvoiceListWhere`
    (`lib/invoices/service.ts`, SQL-pushed, not JS-filtered), `GET
    /api/invoices`, and `useInvoices`/`useMissingExchangeRateCount`; a
    dismissable-by-toggle `ExchangeRateFixBanner` on `/invoices` that
    switches the list to an affected-only view; a warning card on the
    invoice detail screen that deep-links (`routes.invoiceEdit(id, {
    focus: "exchangeRate" })`) straight to the composer's exchange-rate
    field (reusing the already-shipped `StepPartner` focus behaviour); and
    `POST /api/nav/submit` now refuses with 409 `code: "missingExchangeRate"`
    before ever calling NAV, instead of a raw 500. No rate is guessed,
    fetched or defaulted anywhere — the user always types it. All 8 plan
    acceptance criteria pass; `npx tsc --noEmit` and `npm run test:unit` are
    green. Nothing under `lib/nav/`, `lib/tax/`, `lib/m2m/` or `marketing/`
    touched; `db/schema.ts` unchanged (risk: **none** — see plan §8).
    Plan: `docs/plans/2026-09-18-backfill-non-huf-invoices-missing-exchange-rate.md`
    Still out of scope, filed as item 11 below: retro-correcting any
    non-HUF invoice already reported to NAV with the old hardcoded
    `exchangeRate=1` (a NAV MODIFY submission question, tax/legal-gated).
    Ship-review follow-up (low severity, from the 2026-09-18 fix-round
    review of `slice/backfill-non-huf-invoices-missing-exchange-rate`):
    - [ ] `invoices.errors.navMissingExchangeRate` is defined in both
      `lib/i18n/locales/hu.ts` and `en.ts` but referenced nowhere in the
      app — `components/invoices/NavStatusCard.tsx` (unmounted by any
      screen, per plan §9 item 5) never reads `ApiError.code`, so a 409
      from `POST /api/nav/submit` still surfaces the server's raw English
      developer sentence, not the Hungarian/English translation, if that
      component is ever wired up. Wiring `NavStatusCard.tsx` was
      explicitly out of scope for this slice; when it is mounted, add
      `missingExchangeRate` to a code-to-i18n-key map there (mirroring
      `ERROR_CODE_I18N_KEY` in `app/(app)/invoices/[id]/index.tsx`) so the
      key stops being dead. Same pattern already filed above for
      `receipts.navMissingExchangeRate`.
    - [x] The invoice-detail warning card's "add rate" `Button`
      (`app/(app)/invoices/[id]/index.tsx`, the `isMissingExchangeRate`
      card) has no `size` prop and no `min-h-11`/`TAP_TARGET_MIN_H` class,
      so it falls under the 44px tap-target floor established by
      `slice/invoice-flow-tap-targets-44px` — on a control that routes the
      user to fix a NAV-blocking problem. Not a regression (other buttons on
      the same screen are similarly unstyled), but new code from this slice
      that had the chance to apply the shared floor and didn't. Add
      `TAP_TARGET_MIN_H` (or `min-h-11`) to this button's className,
      alongside `ExchangeRateFixBanner`'s button, for consistency.
      **Shipped** (`slice/exchange-rate-warning-button-tap-target`,
      2026-09-21): rather than decorate this one button, the 44px floor
      moved into `components/ui/button`'s `buttonStyle` itself (exported,
      backed by `lib/ui/tap-target.ts`'s `TAP_TARGET_MIN_H`/
      `TAP_TARGET_ICON_BOX`) so every `Button` in the app clears it by
      construction — `default`/`sm`/`lg` now carry `min-h-11`, `icon` is a
      44×44 box, and `sm`/`lg` keep their `px-3`/`text-xs`/`px-8` scale.
      The warning-card button also keeps an explicit `TAP_TARGET_MIN_H` in
      its className (redundant by design, matching
      `ExchangeRateFixBanner`). While in the same file: the mark-paid
      method picker now renders through `ChoicePill`/`ChoicePillGroup`
      instead of a hand-rolled `Pressable` copy; the linked-document rows
      (storno/helyesbítő/díjbekérő links) are now 44px rows with
      `accessibilityRole="link"` instead of a ~20px text sliver; and
      `OverflowMenu`'s trigger (where Storno/Törlés live) and its items are
      44px. No `lib/tax/`/`lib/nav/`/`lib/m2m/` or marketing changes, no new
      i18n keys, no schema change. New test:
      `components/ui/button/tap-target.test.ts`; extended
      `__tests__/screens/invoice-detail.test.tsx`,
      `components/layout/OverflowMenu.test.tsx`,
      `components/layout/OverflowMenu.web.test.tsx`. `npx tsc --noEmit` and
      `npm run test:unit` (214 suites / 1355 tests) green.
      Plan: `docs/plans/2026-09-21-exchange-rate-warning-button-tap-target.md`.
11. [~] needs sign-off (PR) — tax/legal sign-off required before merge (PR,
    not auto-ship). Retro-correct non-HUF invoices already reported to NAV
    with the old hardcoded `exchangeRate=1` — filed by item 10
    (`slice/backfill-non-huf-invoices-missing-exchange-rate`). Before the
    item-3 fix, every non-HUF invoice's NAV submission reported a HUF VAT
    base computed at an implicit rate of 1, which is wrong for any invoice
    not actually in HUF. A previously reported invoice's NAV record now
    disagrees with reality. Fully automating the fix would mean emitting a
    NAV **MODIFY** submission with the corrected HUF amounts on the app's
    own initiative — a real tax consequence, not a UI fix, and out of scope
    forever for this item (see plan §9.1). **Tax/legal-gated: needs its own
    plan and explicit human sign-off before any code that emits a MODIFY
    report ships** (per CLAUDE.md's phase-1 launch gate and `lib/nav/`
    production-behaviour sign-off rule).

    This slice (`slice/retro-correct-non-huf-invoices-nav-modify`)
    implements the detect/quantify/explain half the plan scoped for a human
    review round, and deliberately stops there — it emits nothing to NAV
    (AC6: no new call site of `submitOutgoingInvoiceToNav`,
    `client.manageInvoice` or `buildNavInvoiceXml`; `app/api/nav/submit+api.ts`
    unchanged; no new endpoint/cron/script; `lib/nav/environment.ts` and NAV
    mode defaults unchanged; no `production` reference). What it adds:
    - `nav_submission` gains three nullable audit columns
      (`reported_currency`, `reported_exchange_rate`, `reported_vat_huf`);
      `submitOutgoingInvoiceToNav` now records what it actually reported
      (currency, `formatExchangeRate`-form rate, per-line-then-summed HUF
      VAT) on every future submission, without changing `tokenExchange`/
      `manageInvoice` call args or the `NavSubmissionResult` shape (AC1).
    - `lib/nav/reported-rate.ts` (new, pure, no I/O):
      `classifyNavExchangeRateReport(invoice, submissions)` — conservative
      by construction: demo-only or no submissions, HUF invoices, and
      storno/modify documents all classify `"none"`; a recorded rate that
      matches is `"ok"`; a differing recorded rate is `"misreported"`
      (`source: "recorded"`); a `null` recorded rate before
      `NAV_EXCHANGE_RATE_FIX_AT` (the commit-instant boundary of item 3's
      fix, `7f926f7`) is `"misreported"` at the known implicit rate of 1
      (`source: "legacyImplicitOne"`); the same case after that instant is
      `"unknown"` — never a guess. The latest non-demo submission by
      `submittedAt` decides (AC2, 10/10 cases tested). `computeNavHufMisreport`
      turns a classified rate gap into reported/correct/delta HUF net/VAT/
      gross, converted per line then summed — the same order
      `buildNavInvoiceXml` uses, and asserted against lines that round
      differently the two ways so NAV's cross-sum check can't regress (AC3).
    - `GET /api/nav/status?invoiceId=…` always returns an
      `exchangeRateReport` field (the classification, enriched with HUF
      amounts when `"misreported"`); auth guard, 404s and the `submissions`
      payload are unchanged; no test needs a live Postgres connection (AC4).
    - A new `NavExchangeRateAuditCard` (purely presentational) renders only
      for `kind: "misreported"` on the invoice detail screen, below the
      existing missing-rate card: shows reported vs. current rate and
      reported vs. correct HUF VAT through the app's formatters; its button
      runs the *existing* `handleCorrection` (`POST /api/invoices/[id]/modify`,
      one request, then navigates to the new helyesbítő draft — the EV
      reviews and submits it themselves) or, when there's no current rate
      to compare against, routes to `routes.invoiceEdit(id, { focus:
      "exchangeRate" })` instead; suppressed once a correction document
      already exists for the invoice; every string via `t()` (AC5).
    - New i18n block `invoices.navExchangeRateAudit.*` in `hu.ts`/`en.ts`
      (`lib/i18n/locales/en.test.ts` green) — reviewed against the plan's
      wording rule: facts and numbers only, no deadline, no "kötelező", no
      Áfa tv. paragraph reference, no penalty claim, no advice.
    - `db/schema.ts` change is additive-only: `drizzle/0004_nav_submission_reported_amounts.sql`
      contains exactly three `ADD COLUMN` statements, no DROP/rename/
      NOT NULL/data statement (AC7). Nothing under `lib/tax/`, `lib/m2m/`
      or `marketing/` touched.

    All 7 plan ACs pass; `npx tsc --noEmit` and `npm run test:unit` (224
    suites / 1502 tests, after the 2026-09-21 fix round) green. **Not
    merged** — per CLAUDE.md this is a
    `lib/nav/` production-behaviour change that tells an EV their filed tax
    record may be wrong, so it becomes a PR for explicit human sign-off
    rather than an auto-merge; suggested reviewer checklist is in the plan
    §8 (is `NAV_EXCHANGE_RATE_FIX_AT` the right boundary — commit vs.
    deploy instant, per OQ-1; does `"misreported"` ever fire on a demo-only
    submission; is the Hungarian copy free of advice; is the migration
    `ADD COLUMN`-only). The auto-MODIFY-submission half of "retro-correct"
    stays permanently out of scope for this item (plan §9.1) — the EV and
    their accountant choose whether/when to issue the correction; InvoHub
    only prepares the draft.
    Plan: `docs/plans/2026-09-21-retro-correct-non-huf-invoices-nav-modify.md`.

- [x] `text-destructive` title on `bg-destructive/10` is below WCAG AA
      contrast — `NavExchangeRateAuditCard.tsx:64-66` recomputed at ~4.13:1
      against `WCAG_AA_NORMAL_TEXT` (4.5) using `lib/theme/contrast.ts`'s own
      formulas (`--destructive` #dc2626 over `--card` white, composited at
      10% alpha → #fce9e9). Pre-existing pattern, not a regression — the
      identical class combination already exists on the exchange-rate
      missing-rate card (`app/(app)/invoices/[id]/index.tsx:428-443`,
      pre-slice on `main`); item 11 adds a second instance of the same
      under-contrast pattern to the same screen. Fix by darkening
      `--destructive` or reducing the `bg-destructive` alpha delta so both
      cards clear AA together, rather than patching per-card (2026-09-21
      fix round, ux)
      Closed 2026-11-08 as obsolete: NavExchangeRateAuditCard and the invoice detail fix card were redesigned onto err/err-wash tokens, and lib/theme/tokens.test.ts asserts err on err-wash >= 4.5:1.

Launch gate (see `docs/product-roadmap.md`): Hungarian invoicing rules
verified against Áfa tv. 169. §, NAV OSA end-to-end certified with test
credentials, security/privacy review passed.

Already shipped:
- [x] Dashboard overdue vs outstanding + VAT from line items
- [x] Saved invoice PDF preview via credentialed blob URL
- [x] New invoice: client picker, company bank prefill, email/NAV on send,
      notes meta
- [x] Server-side invoice list status + search filters
- [x] Login polish + HU/EN language switcher + EV-first nav order
- [x] Floating transparent marketing nav, HU/EN marketing copy fixes,
      cookie-consent CTA

Remaining for the launch gate:
- [ ] Authenticated create→preview→PDF E2E (blocked on the Phase 0 auth
      test-user item above)
- [x] AAM/TAM/fordított adózás review — confirm invoice VAT-treatment text
      and 0%-VAT handling match `.claude/skills/hu-invoicing-rules/SKILL.md`
      (mark anything the skill flags "ellenőrizendő" as needing human tax
      sign-off before closing this item)
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] Invoice numbering sequence — confirm gapless, concurrency-safe
      numbering (a DB-level sequence/constraint, not just an in-app
      counter) in `lib/invoices/` / `db/schema.ts`
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] Payment fields completeness — payment method, bank account, due-date
      handling reviewed end to end (`lib/payments/`, `db/schema.ts`)
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] Storno / helyesbítő correction linkage — correction and cancellation
      invoices must reference the original invoice id and remain
      NAV-reportable, not just an internal note
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] Invoice edit screen for draft/unsent invoices
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] NAV OSA 3.0 real client wiring with an explicit demo/test/production
      mode switch surfaced in settings (never defaulting to production)
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] NAV submission status polling UI — poll transaction status after
      submit and surface rejection reasons, not just a boolean
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] Company lookup via NAV `queryTaxpayer` to auto-fill buyer/company
      details instead of manual entry only
      (Implemented in the 2026-09-14 platform overhaul — see docs/audits/2026-09-14/REPORT.md. Formal Hungarian tax-professional verification is still part of the Phase 1 launch gate, tracked there, not here.)
- [x] NAV `<invoiceReference>` block for STORNO/MODIFY submissions —
      `lib/nav/invoice-xml.ts`'s `buildNavInvoiceXml` now emits it
      (originalInvoiceNumber/modifyWithoutMaster/modificationIndex, in that
      element order) as the first child of `<invoice>`, before
      `<invoiceHead>`. Verified against the real element name/order/nesting
      by fetching `invoiceData.xsd` from nav-gov-hu/Online-Invoice directly
      (`InvoiceReferenceType`, referenced as `invoiceReference` inside
      `InvoiceType`'s sequence) — not guessed. Also corrected a wrong
      assumption in the earlier comment: `invoiceCategory` (kept as
      "NORMAL") is unrelated to create/modify/storno — that axis is the
      manageInvoice operation attribute, already handled correctly.
      `lib/nav/submit-outgoing.ts` resolves the referenced invoice's real
      NAV invoiceNumber (via `lib/invoices/service.ts#getInvoiceById`, not
      the internal id) and sets `modifyWithoutMaster` from whether that
      original ever reached a "done" NAV status
      (`lib/nav/submission-history.ts`), rejecting the submission outright
      if the reference is missing or unresolvable rather than silently
      submitting invalid XML. Not yet exercised against a real NAV test
      account (needs `NAV_TEST_*` configured — see docs/nav-test-setup.md)
      — do a real storno/modify test submission once that's set up, as a
      final check before relying on this for production.
- [ ] NAV OSA round-trip verification — close the loop on whether submitted
      invoice data actually arrives at NAV correctly, not just that
      `manageInvoice` returns without error. Two parts:
      (1) implement `queryInvoiceData` in `lib/nav/real-client.ts` /
      `lib/nav/types.ts` (currently missing — the only NAV op that reads
      back exactly what NAV stored for a submitted invoice number), then
      extend `scripts/nav-check.mjs` (or a new script/test) into a real
      round trip against the already-configured `NAV_TEST_*` account:
      `manageInvoice` a real test invoice → poll `queryTransactionStatus`
      until DONE → `queryInvoiceData` → assert the returned data matches
      what `buildNavInvoiceXml` sent, field by field, across a fixture
      matrix (AAM/TAM/fordított adózás, storno, helyesbítő/modify, non-HUF
      exchange rate, payment method/date). (2) validate `buildNavInvoiceXml`
      output against NAV's published `invoiceData.xsd`/`invoiceBase.xsd`
      before submission, as a network-free check catching structural
      regressions on every change. Directly closes the open items in
      `docs/nav-test-setup.md` ("Nyitott kérdések" — full `manageInvoice`
      round trip never tested with a real test account) and is part of the
      Phase 1 launch gate ("NAV OSA end-to-end certified with test
      credentials") below. (2026-09-15, from chat)
- [x] Invoice creation (`app/(app)/invoices/new.tsx`) is one long, flat
      scroll with ~16 fields and no sectioned/step flow on mobile —
      consider a step/accordion flow (Recipient → Dates/Payment → Line
      items) or collapsing less-common fields behind "more options" to
      shorten the pre-line-items scroll distance. (ux-mobile)
      Plan: `docs/plans/2026-09-14-invoice-creation-step-flow-mobile.md`
      **Shipped 2026-09-15** by the app UX overhaul (item 0 above): a
      shared 3-step composer (`components/invoices/composer/`) — Partner →
      Tételek → Ellenőrzés & küldés — renders one step at a time on mobile
      with a sticky total bar; desktop shows the same steps in a 2-column
      layout with a persistent summary/preview panel. Superseded this
      item's original "accordion" design decision (the shipped shape is a
      stepper, not an accordion) — see
      `docs/design/app-ux-spec-2026-09-14.md` §2 for the as-built spec.
- [x] Notification bell tap target (`components/navigation/
      MobileAppHeader.tsx`) is ~42px, just under the 44px minimum — bump
      padding to p-3 or add hitSlop (2026-09-14 audit, ux-mobile)
      **Shipped** by item 8 above (`slice/invoice-flow-tap-targets-44px`):
      the bell now renders `TAP_TARGET_ICON_BOX` (`h-11 w-11 items-center
      justify-center`) plus `hitSlop={8}`.
- [x] Multiple inline-choice pill buttons across the invoice flow are
      under the 44px tap-target minimum: VAT category/rate pills
      (`components/invoices/LineItemEditor.tsx`), payment-method/currency/
      deadline pills (`app/(app)/invoices/new.tsx`), and filter pills
      (`app/(app)/invoices/index.tsx`) — establish a shared "choice pill"
      component with a minimum 44px height instead of ad hoc
      Pressable+className (2026-09-14 audit, ux-mobile)
      **Shipped** by item 8 above. The file references here were stale by
      the time this shipped: the composer rewrite had already replaced
      `LineItemEditor.tsx` (dead code, still not deleted — see item 8's
      follow-up note) with `composer/VatCategoryPicker.tsx`, and
      `app/(app)/invoices/new.tsx` with the `composer/StepPartner.tsx`
      pills — both now render through the new `ChoicePill` primitive
      (`components/ui/choice-pill/`), as does the extracted
      `InvoiceFilterChips.tsx`.
- [x] "Load demo data" empty-state CTA (`app/(app)/invoices/index.tsx`)
      routes unconditionally to Settings, but the demo-seed control there
      is hidden unless `EXPO_PUBLIC_ALLOW_DEV_SEED` is set (default off) —
      hide the CTA when the flag is off, or route straight to the seed
      control when it's on (2026-09-14 audit, ux-desktop)
      **Shipped 2026-09-15** by the app UX overhaul (item 8 above): the
      empty-state action now goes straight to `routes.newInvoice`
      (`t("nav.newInvoice")`, "Új számla") instead of Settings, so the
      demo-seed-visibility problem no longer applies.
- [x] A partially-paid invoice past its due date never surfaces as
      overdue in its own status — `deriveInvoiceStatusFromPayment`
      (`lib/invoices/payment-status.ts`) only compares against `dueDate`
      in the `paidAmount <= 0` branch; once partially paid it
      unconditionally returns "partially_paid" regardless of due date.
      Introduce a combined status or an additional overdue flag the UI can
      badge; add a test for paidAmount between 0 and total with a past due
      date. (2026-09-14 audit, feature)
      **Shipped 2026-09-15** on `slice/dashboard-overdue-partially-paid`.
      Left `deriveInvoiceStatusFromPayment` itself unchanged — its job is
      to pick the status to *persist* at the moment of a mark-paid action,
      and `lib/reminders/process.ts` (the cron that later flips a stale
      invoice to "overdue") **deliberately** never touches a
      `partially_paid` row, specifically to avoid discarding the
      partial-payment signal (see that file's own comment) — adding a new
      persisted status/enum value would mean a `db/schema.ts` change,
      which this repo's rules keep out of an auto-merged slice. Instead
      found and fixed the actual observable impact: `lib/dashboard/
      summary.ts`'s `overdueTotal`/`overdueCount`/`oldestOverdueDays`
      (both the pure `computeDashboardSummary` and the SQL-backed
      `getDashboardSummaryFromDb`) filtered strictly on
      `status === "overdue"`, so a partially-paid invoice past due
      permanently disappeared from the dashboard's overdue widget even
      though it genuinely is overdue money — undercounting, not just a
      cosmetic label gap. Added `isDashboardOverdue()`, which re-derives
      "overdue" from the due date for the `partially_paid` case only
      (reusing `isOverdue()` from `lib/invoices/status-visuals.ts`, the
      same derivation the invoice detail screen already uses for display,
      D3) while leaving `status === "sent"`/`"unpaid"` behavior exactly as
      it was — narrowly scoped to the one case the cron permanently skips,
      not a broader change to when a not-yet-cron-flipped invoice counts
      as overdue. The SQL path's grouped-by-status query can't see due
      dates per row, so the previous "which invoices are overdue"
      subquery (used for `oldestOverdueDays`) was extended to also pull
      partially-paid rows whose due date has passed and to sum their
      gross amount, replacing the status-only `overdueTotal` from the
      grouped fold. New tests in `lib/dashboard/summary.test.ts` cover a
      partially-paid-and-overdue invoice contributing to all three
      overdue fields while a partially-paid-not-yet-due invoice does not,
      and that `outstanding` is unaffected either way. `npm run
      typecheck` and `npm run test:unit` green (197 suites / 1113 tests).
- [~] needs sign-off (PR) (slice/e-nyugta-nav-receipt-api)
      e-nyugta (nyugtaadat-szolgáltatás) client targets an endpoint and
      schema that do not exist — `lib/nav-receipt/environment.ts` posts to
      `https://api-test.onlineszamla.nav.gov.hu/receipt-if/v1` with
      `schemas.nav.gov.hu/receipt/1.0/*` namespaces invented in
      `xml-builder.ts`. NAV published the real machine interface on
      2026-08-27 (`nav-gov-hu/eRECEIPT`: spec
      `docs/specification/NAV_Nyugta_adatszolgaltatas_IF_specifikacio_v1.2.pdf`,
      schema `xsd/1.1/receipt_datareport/receipt-if-schema-v1.1.xsd`, test
      base `https://bv-receipt-if.enyugta.nav.gov.hu/v1/`). Rebuild token
      exchange, request signature and the report XML against that XSD, test
      environment only. Electronic receipt data reporting has been mandatory
      since 2026-09-01 and NAV only waives penalties through the end of
      2026, so this is a real launch blocker for any EV issuing nyugta.
      (needs tax/legal sign-off)
      Plan (slice 1 of 3): `docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md`
      (supersedes `docs/plans/2026-09-16-e-nyugta-nav-receipt-api.md`, which
      was planned but never built — the slice branch is still at `main`.)
      Planning fetched the real sources on 2026-09-16 and corrected three
      premises of this entry: (a) the published latest is now spec **v1.3**
      and XSD **1.1.1** (1.1.1 only widens `ReceiptSerialNumberType`, the
      request structure is unchanged); (b) the real namespace is
      `http://schemas.nav.gov.hu/NTCA/1.0/receipt` over
      `nav-gov-hu/Common` tag `common-2.0.0-rc.2`, and the operations are
      `POST /auth/token` + `POST /receipt/create` (JWT `Authorization:
      Bearer`), not a "token exchange" + `createReceiptDataReport`; (c) the
      `requestSignature` formula is **identical** to the OSA one already
      implemented in `lib/nav/crypto.ts`
      (SHA3-512(requestId + yyyyMMddHHmmss UTC + signKey), uppercase) — the
      spec's own worked example was verified to reproduce byte-for-byte and
      becomes a test fixture. The biggest correctness gap the entry does not
      name: NAV wants **gross totals per ÁFA *category name*** (`0%`, `5%`,
      `18%`, `27%`, `Alanyi adómentes`, `Egyéb` from `/vat-category/list`),
      not the net/VAT/gross triple the current builder sends — so an **AAM
      EV** must report under `Alanyi adómentes`, and a day mixing HUF and
      EUR receipts needs **one report per currency**. Slice 1 covers auth +
      `/receipt/create` + the payload rebuild; `/receipt/list`+`/detail`
      (slice 2) and `/receipt/modify`+`/invalidate` for storno nyugta
      (slice 3) stay open.
      Re-planning on 2026-09-18 downloaded and read
      `receipt-if-schema-v1.1.1.xsd` plus the `common-2.0.0-rc.2`
      `service`/`authservice`/`type`/`customer` schemas, confirmed the
      `CreateReceiptRequest` child sequence and the gross-per-category
      payload, and found three further traps: (a) `AuthTokenRequest` uses
      `LegacyContextType`, whose `requestId` is `[+a-zA-Z0-9_]{1,30}` — a
      `randomUUID()` is **invalid** there, while business requests do
      require a UUID; (b) `taxPayerId` is the **8-digit törzsszám**
      (`[0-9]{8}`), not the full `12345678-1-42` tax number; (c)
      `exchangeRate` is required-but-nillable and bounded `1..1000`, and
      `receipt` has no rate column at all — so slice 1 reports HUF days with
      `xsi:nil` and **refuses** non-HUF days rather than inventing a rate.
      The VAT **category names** are not in the XSD (only a pattern), so they
      stay an unverified constant with a sourced TODO until the tax/legal
      sign-off checks them against spec §5.9 / `/vat-category/list`.
      Follow-up item this slice files: additive `receipt.exchangeRate`
      (numeric, nullable) — it is what unblocks non-HUF nyugta reporting.
      **PR opened 2026-09-18** (`slice/e-nyugta-nav-receipt-api`, commit
      `484cc85`, includes a fix-round pass correcting a currency-group
      mixup on the receipt detail screen) — not merged, pending tax/legal
      sign-off per §8's OQ-1…OQ-6; `npx tsc --noEmit` and `npm run
      test:unit` (207 suites / 1254 tests) are green on the branch. 2
      low-severity follow-ups filed below (acceptance/ux dimensions), none
      blocking.
- [~] needs sign-off (PR) **Ship-review follow-up (low, `slice/e-nyugta-nav-receipt-api`,
      2026-09-18)** — `receipts.navMissingExchangeRate` is defined in both
      `lib/i18n/locales/hu.ts:555` and `en.ts:555` but referenced nowhere
      else in the repo. The message actually shown for a blocked non-HUF
      receipt group comes from `BLOCKED_MESSAGE_HU`, a raw Hungarian string
      literal duplicated identically in
      `app/api/receipts/[id]/submit-nav+api.ts:20-21` and
      `app/api/cron/nav-receipt-report+api.ts:16-17`, written into
      `navReceiptSubmission.errorMessage` and rendered as-is (no `t()`
      call) in `app/(app)/receipts/[id]/index.tsx:201`. An English-locale
      user sees the raw Hungarian sentence instead of the English
      translation already sitting unused in `en.ts`. Fix: store the stable
      reason code (`BlockedReceiptGroup.reason` already provides
      `"missing_exchange_rate"`) in `errorMessage` instead of a
      pre-rendered sentence, and render it client-side via
      `t("receipts.navMissingExchangeRate")`, deleting the duplicated
      literal from both API route files.
      **Built 2026-09-18** (`slice/receipt-blocked-message-i18n-fallback`,
      branched off `slice/e-nyugta-nav-receipt-api`, not `main` — see
      `docs/plans/2026-09-18-receipt-blocked-message-i18n-fallback.md` §0).
      New `lib/receipts/nav-error-code.ts`
      (`isNavReceiptBlockedReason`/`navReceiptErrorI18nKey`) is the single
      code↔key mapping; both API routes now write
      `errorMessage: group.reason` (`"missing_exchange_rate"`), the
      `[id]+api.ts` HUF/non-HUF discriminator uses
      `isNavReceiptBlockedReason(row.errorMessage)` instead of string
      equality against translated copy, and the detail screen's NAV block is
      extracted into `components/receipts/ReceiptNavCard.tsx`, which renders
      `t("receipts.navMissingExchangeRate", { currency })` for a known code
      and NAV's own text verbatim otherwise. `navMissingExchangeRate` copy
      reworded in both locales to interpolate `{{currency}}`. `npx tsc
      --noEmit` clean; `npm run test:unit` green (209 suites / 1268 tests,
      +2 suites / +14 tests over the 207/1254 parent-branch baseline).
      **This is a stacked PR onto `slice/e-nyugta-nav-receipt-api`, not
      `main`** — that parent slice is still pending its own tax/legal
      sign-off (OQ-1…OQ-6 above); Ship must not merge either branch to
      `main` on its own. Deferred (plan §9, unchanged from the parent
      slice): the additive `receipt.exchangeRate`/`navReceiptSubmission
      .currency` columns, and the pre-existing `selectable`-prop web console
      warning (separate filed follow-up below).
      **PR opened 2026-09-18**: https://github.com/nagybrandy/invohub/pull/19
      (`slice/receipt-blocked-message-i18n-fallback`, base
      `slice/e-nyugta-nav-receipt-api`, commit `6964405`) — not merged,
      needs sign-off on both this stacked PR and its parent slice's OQ list.
      2 low-severity ship-review follow-ups filed below (acceptance/ux
      dimensions), none blocking.
      Plan:
      `docs/plans/2026-09-18-receipt-blocked-message-i18n-fallback.md`
      **Base branch is `slice/e-nyugta-nav-receipt-api`, not `main`** — none
      of the named symbols exist on `main` (that slice is still unmerged,
      pending tax/legal sign-off). This becomes a stacked PR onto that
      slice and must not be auto-merged to `main`. Planning also found that
      the Hungarian sentence is load-bearing as a *database discriminator*:
      `app/api/receipts/[id]+api.ts` tells a blocked non-HUF row apart from
      a HUF row for the same `reportDate` by exact-matching that sentence,
      so any copy edit would silently attach the wrong currency group's NAV
      status to a receipt. Moving to the stable `missing_exchange_rate`
      code removes that latent bug, which is why this "low" item is worth
      doing properly rather than as a one-line `t()` wrap.
- [x] **Ship-review follow-up (low, `slice/e-nyugta-nav-receipt-api`,
      2026-09-18)** — the new NAV-report-id row in
      `app/(app)/receipts/[id]/index.tsx` repeats a pre-existing
      `selectable` prop console error on web ("Received `true` for a
      non-boolean attribute"), matching the unchanged `qrUrl` text a few
      lines below it in the same file. Not a new regression — out of scope
      for this PR — but worth a follow-up to replace `selectable` on web
      Gluestack `Text` with the web-safe equivalent (or gate it behind
      `Platform.OS !== 'web'`) across both occurrences in this file.
      Closed 2026-11-08 as obsolete: components/ui/text/index.web.tsx consumes `selectable` (becomes the select-text class) and no longer forwards it to the DOM.
- [x] **Ship-review follow-up (low, `slice/receipt-blocked-message-i18n-fallback`,
      2026-09-18)** — vacuous assertion in
      `components/receipts/ReceiptNavCard.test.tsx` never exercises anything.
      Line ~47: `expect(json).not.toContain(">missing_exchange_rate<")` where
      `json = JSON.stringify(tree.toJSON())`. react-test-renderer's `toJSON()`
      output (confirmed via `__tests__/mocks/gluestack-ui.tsx`, which maps
      Gluestack primitives to plain RN `View`/`Text`) is a plain nested JS
      object tree, and `JSON.stringify()` of that structure never contains
      literal `<`/`>` characters — those are HTML/JSX syntax, not part of
      this JSON serialization. The assertion therefore passes unconditionally
      regardless of what the component renders. The preceding line
      `expect(json).toContain("receipts.navMissingExchangeRate")` is the only
      assertion in this test that actually covers AC4.1. Fix: drop the
      vacuous `not.toContain(">missing_exchange_rate<")` line (redundant,
      provides no coverage), or replace it with a real negative check such as
      `expect(json).not.toContain('"missing_exchange_rate"')` to assert the
      raw code string is absent from the serialized tree.
- [x] **Ship-review follow-up (low, `slice/receipt-blocked-message-i18n-fallback`,
      2026-09-18)** — live UX screenshot capture for the receipt NAV card
      could not be completed in this review environment (no DB/auth
      credentials); informational only, not a code defect. CONFIRMED on
      re-check: (1) the review worktree has no `.env` (only `.env.example`),
      so `db/index.ts` throws `DATABASE_URL is not set` the moment any
      server module — including the receipt detail API route this branch
      touches (`app/(app)/receipts/[id]/index.tsx` via
      `app/api/receipts/[id]+api.ts`) — is hit, making any authenticated
      screen unreachable without a real DB; (2) CLAUDE.md restricts the
      production Neon `DATABASE_URL` to the owner's main checkout only, so
      copying it into a throwaway review worktree would violate that rule
      (correctly not done); (3) `components/receipts/ReceiptNavCard.tsx`'s
      own header comment confirms it is a "Pure extraction of the NAV status
      card from the receipt detail screen," and diffing it against the
      pre-refactor inline JSX at commit `484cc85` shows byte-identical
      structure/classNames — only `{navError}` became `{errorText}`; (4) the
      new en/hu `navMissingExchangeRate` strings (97/94 chars with `currency`
      interpolated) are both shorter than the 169-char Hungarian error
      string already rendered and visually confirmed (commit `016cddf`
      audit screenshots) to wrap cleanly across 4 lines at 375px/1440px with
      no overflow — so the static-diff substitution is sound. No action
      required; if a fresh visual re-check is still wanted, run it from a
      session with E2E test credentials and a scratch (non-production)
      `DATABASE_URL`, e.g. during a future Ship phase's own worktree smoke
      pass.
      Closed 2026-11-08 as obsolete: informational review-environment note, explicitly 'no action required'; ReceiptNavCard shipped.
- [~] folyamatban (slice/non-huf-invoice-exchange-rate-nav-xml)
      Non-HUF invoices report a false HUF VAT base to NAV — confirmed
      resolved: `lib/nav/invoice-xml.ts` now emits the real
      `<exchangeRate>` (and every `…HUF` element) from `invoice.exchangeRate`
      instead of hardcoding `1`, refuses to submit a non-HUF invoice with no
      usable rate, and the PDF/preview show the rate used and the HUF VAT
      amount. (needs tax/legal sign-off — which rate and which date govern
      the HUF VAT amount is an Áfa tv. question, not a code choice)
      Same item as priority #3 above. Plan:
      `docs/plans/2026-09-15-non-huf-invoice-exchange-rate-nav-xml.md`
      Planning also found two write-path leaks the item's text did not
      name, both in scope of that plan: `POST /api/invoices` never copies
      `body.exchangeRate` (so the composer's rate is dropped on every newly
      created invoice — `PATCH` keeps it, which is why the field looks like
      it works when editing), and `lib/invoices/create-from-payload.ts`
      (`POST /api/v1/invoices`) has no `exchangeRate` field at all. See
      priority #3's note above for implementation status (2026-09-15).
- [x] Shipped 2026-09-15 (slice/nav-xml-payment-method-date)
      Payment method never reaches the NAV XML —
      `lib/nav/invoice-xml.ts` defers it as "schema placement not
      verified", but `invoiceDetail` in the published `invoiceData.xsd`
      carries `paymentMethod` and the column already exists
      (`invoice.paymentMethod`). Map transfer/cash/card/other to the XSD's
      own enum, verified by fetching the schema rather than
      guessing, with a fixture test like the `invoiceReference` work.
      (needs tax/legal sign-off)
      Same item as priority #4 above. Plan:
      `docs/plans/2026-09-15-nav-xml-payment-method-date.md`
      Correction found while planning (schema fetched 2026-09-15): the
      `paidAt` half of this item's title is a false premise.
      `invoiceDetail/paymentDate` is documented in the XSD as "Fizetési
      határidő" / "Deadline for payment", and the builder already emits
      `invoice.dueDate` there — correctly. `InvoiceDetailType`,
      `ConventionalInvoiceInfoType` and `AdditionalDataType` contain no
      actual-payment-date element, so `invoice.paidAt` stays out of the
      XML rather than being smuggled into `additionalInvoiceData`. The
      slice instead adds `paymentMethod` and normalizes the emitted dates
      to `InvoiceDateType` shape (date-only, ≥ 2010-01-01), which the
      current raw pass-through of a `text` due date does not guarantee.
      Implemented: `lib/nav/invoice-fields.ts` (new: `toNavPaymentMethod`,
      `toNavDate`) + `lib/nav/invoice-xml.ts`; AC1-15 in the plan all green,
      `npx tsc --noEmit` clean, `npm run test:unit` green. This is
      tax/legal-gated (mandatory NAV data-report content) and shipped as a
      PR for human sign-off per CLAUDE.md, with OQ-1…OQ-5 in the PR body.
      **Shipped 2026-09-15. Reviewed and merged 2026-09-15 (owner sign-off)**
      together with priority #3's exchange-rate slice — the merged
      `<invoiceDetail>` emits `currencyCode`, `exchangeRate`,
      `paymentMethod`, `paymentDate` in that verified schema order, so both
      slices' NAV XML changes are present with none silently dropped.
- [~] folyamatban (slice/dijbekero-convert-to-invoice)
      Díjbekérő (proforma) is a dead end — `lib/invoices/numbering.ts` mints
      DBK-/ELO- numbers and `lib/i18n/locales/hu.ts` labels them, but there
      is no way to turn a paid díjbekérő into the actual számla: nothing in
      `app/(app)/invoices/[id]/index.tsx`, `lib/invoices/service.ts` or
      `app/api/invoices/[id]/duplicate+api.ts` converts one document type
      into the next. Add a "convert to invoice" action that copies lines and
      client data into a new INV document and links the two, which is the
      standard collect-then-invoice flow every Hungarian competitor ships
      and the reason an EV issues a díjbekérő at all.
      Same item as priority #5 above. Plan:
      `docs/plans/2026-09-15-dijbekero-convert-to-invoice.md`
      Planning also confirmed two adjacent bugs the item's text did not
      mention, both fixed in this slice because the new flow makes them
      reachable: "Sztornó" and "Helyesbítő számla" are currently offered on a
      díjbekérő, and both mint a real `INV-` number out of the *invoice*
      sequence (`sequenceBucketForDocType` maps storno/modify to the
      `invoice` bucket) for a cancellation of a document that was never a
      számla — a hole in the continuous invoice numbering. Also confirmed
      *not* a problem: a díjbekérő is never auto-submitted to NAV
      (`useInvoiceComposer` only submits on `status === "sent"`), and the
      converted document is a plain draft, so it reaches NAV only through
      the existing explicit composer toggle. Risk: **schema** (one additive
      nullable `invoice.converted_from_invoice_id` column + index) — not
      tax/legal-gated; the díjbekérő document disclaimer ("nem számla, áfa
      levonására nem jogosít") is deliberately left out of this slice as a
      separate, sign-off-gated follow-up.
      **PR opened 2026-09-15** (`slice/dijbekero-convert-to-invoice-impl`,
      includes a fix-round-1 pass surfacing convert/storno/modify error
      codes and fixing mobile convert access) — not merged, pending review
      sign-off; 5 low-severity follow-ups filed above (acceptance/ux
      dimensions), none blocking.
      **PR merged 2026-09-15.** Fix-round-2
      (`slice/dijbekero-proforma-to-invoice-flow`, 2026-09-18) closed F1-F4
      above (double-conversion race, missing links-card test, the
      redundant `runAction`, and cancelled-vs-live link rendering) and
      added the one remaining real EV value: a converted díjbekérő now
      shows "Számlázva" and an "open existing" menu action in both the
      desktop table and the mobile card list instead of looking identical
      to an unconverted one. `npx tsc --noEmit` clean, `npm run test:unit`
      green (1237 tests). Still `[~]`, not `[x]`: the díjbekérő document
      disclaimer text ("nem számla, áfa levonására nem jogosít") stays
      deliberately out of scope, sign-off-gated, as recorded above and in
      the fix-round-2 plan §9 — that is the one piece left before this
      whole item can close.

- [~] folyamatban (slice/hungarianize-brand-invoice-preview-pdf)
      Invoice document preview/PDF remains English and unbranded
      (`lib/invoices/preview-html.ts`) — confirmed still live: both the
      new composer's sticky mini-preview and the finalized invoice
      detail's "Előnézet" render "DRAFT", "Status: unpaid", "Bill to:",
      "Description/Qty/Unit/VAT/Total" in English with no InvoHub
      branding. Already explicitly out of scope for the 2026-09-14 app
      UX/UI overhaul (spec §8), but the composer redesign now puts this
      preview in a permanent sidebar on every invoice screen instead of a
      separate preview tab, so it's more visible than before — prioritize
      this as the next queue item. (2026-09-15 audit, ux-desktop)
      Same item as priority #2 above. Plan:
      `docs/plans/2026-09-15-hungarianize-brand-invoice-preview-pdf.md`
      See priority #2's note above for implementation status (2026-09-15).
- [x] Ranade weight 500 is defined (`global.css`, `@font-face`,
      `public/fonts/ranade-500.woff2`) but never actually requested by any
      heading — every `font-heading` usage is paired with
      `font-bold`/`font-semibold`, and `components/ui/heading/styles.tsx`
      bakes `font-bold` into the shared `Heading` base style, so no
      rendered heading can ever hit weight 500. The app UX spec's AC4
      (`docs/design/app-ux-spec-2026-09-14.md:1250`,
      `document.fonts.check('500 16px Ranade') === true`) is therefore
      unimplemented and unsatisfiable as written — no e2e spec checks it
      either (`grep -rl "Ranade\|fonts.check" e2e/` is empty). Not a
      visible UI defect (Ranade 700, the weight every heading actually
      uses, loads and renders correctly) — this is a spec/test-authoring
      gap, not a regression. Either rewrite AC4 to check weight 700, or
      apply `font-medium` somewhere in the heading scale and add the
      missing e2e check. (2026-09-15 audit, acceptance)
      Closed 2026-11-08 as obsolete: Ranade was removed in the 2026-11 redesign (SPEC.md: remove Ranade; fonts are now Stack Sans), so the weight-500 AC4 no longer applies.
- [x] Composer line-item row still needs horizontal scrolling within
      itself at 1440px to show every column beside the fixed 400px
      summary panel (~680px available vs. ~1068px needed for the spec's
      full 8-column layout, including the description field's 240px
      minimum). (2026-09-15 audit, ux-desktop) Fixed on
      `slice/composer-line-item-horizontal-scroll-1440` per
      `docs/plans/2026-09-18-composer-line-item-horizontal-scroll-1440.md`:
      step 2 now spans the full content column (no 400px summary, no 720px
      form cap — `composerDesktopLayout()`), the row merges Menny./Egység
      and Nettó/Bruttó into 6 columns (`grid-columns.ts`,
      `composerGridMinWidth() === 860`), which fits the 1112px available at
      1440px (was 680px). Sticky totals bar + `previewSlot` keep INV-9/
      INV-13 (see `docs/decisions/2026-09-18-composer-items-step-full-width-grid.md`).
- [x] `components/notifications/NotificationPanel.tsx` has substantial
      pre-existing hardcoded English chrome text ("Notifications", "Mark
      all read", "Refresh", empty-state copy, "Just now"/"Xh ago") — left
      untouched by the 2026-09-15 i18n fix that only covered generated
      notification *content*, not the panel's own chrome. (2026-09-15
      audit, i18n) Fixed on `slice/notification-panel-i18n-chrome-text`
      per `docs/plans/2026-09-21-notification-panel-i18n-chrome-text.md`:
      the panel now reads every chrome string through `useTranslation`
      (`notifications.panel.*` / `notifications.when.*`, hu+en), a new
      pure `lib/notifications/relative-time.ts` replaces the buggy
      `formatWhen` (no more "Just now" mislabeling 55-minute-old items, no
      more negative-hour clock-skew garbage, absolute dates go through
      `formatDateOnly` for the HU/EN-aware format), the empty `<DrawerCloseButton />`
      is replaced with a visible labelled 44×44 lucide `X` button, both
      action buttons and every row Pressable clear `TAP_TARGET_MIN_H`, and
      the redundant inner `ScrollView` (double-nested inside `DrawerBody`,
      itself a `ScrollView`) is removed. Row *content* (titles/bodies)
      stays English — that's the separate, still-open content-localisation
      item below; out of scope here per the plan.
- [~] needs sign-off (PR) (slice/notification-panel-i18n-chrome-text) —
      AC7 of `docs/plans/2026-09-21-notification-panel-i18n-chrome-text.md`
      requires the empty-state description to name exactly "lejárt
      számlák, NAV-beküldés, emlékeztetők" (overdue invoices, NAV
      submission, reminders). The shipped copy (`lib/i18n/locales/hu.ts` /
      `en.ts` `notifications.panel.empty.description`,
      commit `2cf14c2`) instead names overdue invoices, invoices
      sent/awaiting payment, and NAV submission — because
      `syncNotificationsFromDomain` (`lib/notifications/service.ts:136-181`)
      only ever emits `overdue_invoice`, `invoice_sent`, and `nav_pending`;
      `payment_reminder` is written solely by the demo-only
      `seedDemoNotifications` (`service.ts:200`), and
      `processPaymentReminders` (`lib/reminders/process.ts`) sends reminder
      emails but never calls `createNotification`. So AC7's literal wording
      does not match what the app actually does today.
      **Round 2:** the plan file was orphaned (existed only on the
      unrelated `fixround1-composer-line-item-horizontal-scroll-1440`
      branch) — it is now committed to `slice/notification-panel-i18n-chrome-text`
      itself so the AC and this note stay next to each other. The copy was
      deliberately left unchanged again: round 1 already changed it once
      without sign-off and review flagged that as a confirmed finding, and
      round 1's follow-up explicitly declined to re-decide it a second
      time; changing it a third time without a human in the loop would
      repeat the same mistake. `tsc --noEmit` and `npm run test:unit` (215
      suites / 1367 tests) are green either way, so this is a product-copy
      decision, not a code defect, and per CLAUDE.md's ship rules this
      slice should go out as a **pull request for explicit human/product
      sign-off**, not an auto-merge by the dev-loop's Ship phase, until one
      of the two options below is chosen. Needs one of:
      (a) formally update AC7 (in `docs/plans/2026-09-21-notification-panel-i18n-chrome-text.md`
      on this branch) to match the shipped, factually-accurate copy, since
      reminders don't populate this panel today; or (b) wire an actual
      `payment_reminder` notification row into `syncNotificationsFromDomain`
      or `processPaymentReminders` (its own TDD slice — out of scope for a
      "risk: none, presentational only" plan) and restore "emlékeztetők" to
      the copy.
- [x] `components/notifications/NotificationPanel.tsx:99` — the close
      button's `className` duplicates centering utilities already provided
      by `TAP_TARGET_ICON_BOX`: `` `items-center justify-center rounded-full
      ${TAP_TARGET_ICON_BOX}` `` where `TAP_TARGET_ICON_BOX`
      (`lib/ui/tap-target.ts`) is already `"h-11 w-11 items-center
      justify-center"` — `items-center justify-center` is written twice.
      Harmless (class-merge dedupes it), just noise for the next reader.
      Fix: drop the explicit `items-center justify-center` and keep
      `className={`rounded-full ${TAP_TARGET_ICON_BOX}`}`.
      (ship-review, notification-panel-i18n-chrome-text, ux, low)
      Closed 2026-11-08 as obsolete: NotificationPanel.tsx was rewritten in the redesign and has no close button at line 99 (it delegates to NotificationPanelContent).
- [x] The tap-target/overflow review of
      `components/notifications/NotificationPanel.tsx` reached its
      "no regression" conclusion by static code tracing only (Button's
      `size="sm"` is `min-h-8` per `components/ui/button/index.tsx:53`,
      overridden by the panel's own `TAP_TARGET_MIN_H` className per tva's
      class-merge; `DrawerBody` is `ScrollView`-backed with base `shrink-0`
      and the panel keeps `flex-1` with no inner `ScrollView`) — not live
      rendered screenshots. Capturing an authenticated 375×812/1440×900
      screenshot was blocked by this session's credential-leakage guard
      (the repo's `.env` holds the production Neon `DATABASE_URL` per
      CLAUDE.md) and was not attempted, so this remains an
      unverified-by-screenshot gap, not evidence of an actual bug. Fix: a
      reviewer with a disposable local Postgres + non-production E2E test
      user should capture the mobile/desktop screenshots before treating
      this as a fully verified UX pass; alternatively build a mocked-auth/
      Storybook harness so `NotificationPanel` can be screenshotted without
      live credentials. (ship-review, notification-panel-i18n-chrome-text,
      ux, low)
      Closed 2026-11-08 as obsolete: NotificationPanel was rewritten in the redesign; the old tap-target/overflow static review no longer describes the current panel.
- [x] Notification rows created before the 2026-09-15 i18n-key encoding
      fix (in the same DB, from earlier test runs) still render as literal
      English text — by design, only newly-synced/newly-seeded
      notifications get the fix. Needs a data migration to backfill, not
      just a code change, if old rows must display correctly too.
      (2026-09-15 audit, i18n) — Shipped in
      `slice/notification-backfill-i18n-legacy-rows`, per
      `docs/plans/2026-09-21-notification-backfill-i18n-legacy-rows.md`.
      Two halves, no raw SQL/`drizzle-kit` data migration: (1)
      `syncNotificationsFromDomain`/`seedDemoNotifications` now store
      `notifications.content.*` encoded keys (via
      `lib/notifications/i18n.ts`'s `encodeNotificationText`) instead of
      literal English prose, with `referenceKey`s unchanged so
      `upsertByReference` updates existing rows in place; (2) a pure,
      anchored `normalizeLegacyNotificationText` maps the 11 exact pre-fix
      strings back to their key+params, feeding `translateNotificationText`
      — used by `NotificationPanel`/`NotificationBanner` at render time
      (old rows show Hungarian immediately, no DB write) and by the new
      `backfillLegacyNotificationText(userId)`, which
      `syncNotificationsFromDomain` now calls first to converge stored
      rows (idempotent — a changed-rows-only `UPDATE` of
      `title`/`body`/`updatedAt`, scoped by `userId`). 10 new
      `notifications.content.*` hu/en keys. `npm run typecheck` and
      `npm run test:unit` green (217 suites, 1422 tests).
- [x] AC3 of the hungarianize-brand-invoice-preview-pdf plan
      (`docs/plans/2026-09-15-hungarianize-brand-invoice-preview-pdf.md:109`)
      literally reads `formatDocumentAmount(1234.5, "EUR") === "1 234,56 €"`,
      which is a typo — 1234.5 rounded to 2 decimals is 1234,50, not ,56.
      `lib/invoices/document-labels.ts` correctly returns `"1 234,50 €"`
      (verified directly against `Intl.NumberFormat("hu-HU")`), and
      `lib/invoices/document-labels.test.ts:66-67` asserts the correct
      value — no code change needed, just fix the plan/AC's literal
      example for future reference. (2026-09-15 audit, acceptance)
- [x] AC15 of the same plan lists literal `"Vevő"` / `"Fizetési
      határidő"` (containing ő) as required PDF `mockDrawnTexts` entries,
      which contradicts AC16 ("every mockDrawnTexts entry satisfies
      isWinAnsiSafe") since `isWinAnsiSafe`
      (`lib/invoices/document-labels.ts`) is false for any ő/ű-containing
      string. `lib/invoices/generate-pdf.ts` routes every drawn string,
      labels included, through `toWinAnsiSafe` (matching the plan's own
      stated intent), so the PDF draws `"Vevö"` / `"Fizetési határidö"`
      — the only self-consistent reading given AC16.
      `lib/invoices/generate-pdf.test.ts:157-183` asserts the
      transliterated form with an inline comment explaining why. No code
      change needed; update AC15's literal text once the real PDF font
      item (embedding a Unicode font) lands and the transliteration is
      removed. (2026-09-15 audit, acceptance)
- [x] `lib/invoices/preview-html.ts` interpolates the PDF template's
      `accentColor` straight into a `<style>` block
      (`--cornflower: ${escapeHtml(accent)}`) without ever calling
      `normalizeHexColor` — `escapeHtml` only escapes `& < > " '`, not
      `; } / *` or whitespace, so it cannot stop CSS-syntax injection.
      `normalizeHexColor` (`lib/invoices/pdf-template/defaults.ts`) is
      only invoked on the write path (`lib/invoices/pdf-template/
      service.ts`'s `upsertPdfTemplate`) — the read path
      (`getPdfTemplate`/`mapRow`) returns the DB value unchanged, so the
      render path's safety depends entirely on the write path always
      being the only source of this value. Call `normalizeHexColor(accent)`
      before interpolating it (in `preview-html.ts` and/or in `mapRow` at
      read time). (2026-09-15 audit, security)
      **Fixed 2026-09-15** on `slice/pdf-template-color-sanitize` — did
      both suggested spots, not just one: `preview-html.ts`'s `accent`
      value now goes through `normalizeHexColor` before interpolation
      (closing the actual injection point), and `pdf-template/
      service.ts`'s `mapRow` now normalizes `row.accentColor` on every
      read too, so the render path's safety no longer depends on every
      past and future write path having validated the value (a legacy
      row, a direct DB edit). `lib/invoices/generate-pdf.ts`'s own
      `template.accentColor` use (pdfkit `fillColor`, not string
      interpolation into markup) was checked and isn't independently
      vulnerable, and is now covered transitively too since it reads the
      same `getPdfTemplate()`-sourced value. New tests: `preview-html.
      test.ts` asserts a malicious `accentColor` value never reaches the
      rendered `<style>` block; `pdf-template/service.test.ts` asserts
      `getPdfTemplate` normalizes a malformed value read back from the
      DB. `npm run typecheck` and `npm run test:unit` green (197 suites /
      1115 tests).
- [x] `focusField: "exchangeRate"` (set on a failed save by
      `composer-logic.ts`'s `validateExchangeRateInput`, applied via
      `setFocusField` in `useInvoiceComposer.ts`) is never consumed or
      cleared — `StepPartner.tsx` only has a ref/focus effect for
      `focusField === "clientName"` (`nameInputRef`), and the
      exchange-rate `Input` has no ref at all, so after a failed save due
      to a missing/invalid rate the state stays stuck at "exchangeRate"
      with no visible effect. Add a ref to the exchange-rate `Input` and
      extend `StepPartner`'s focus effect to also handle
      `focusField === "exchangeRate"`, focusing it and calling
      `clearFocusField()` the same way the clientName branch does.
      (2026-09-15 ship review of slice/non-huf-invoice-exchange-rate-nav-xml,
      acceptance)
      **Fixed 2026-09-15** on `slice/composer-exchange-rate-focus`. Also
      found and handled a wrinkle the item's text didn't call out: the
      exchange-rate field lives inside the "Dates/Payment" section, which
      is **collapsed by default** (`showDatesPayment`) — a naive
      copy-paste of the clientName branch would call `.focus()` on a ref
      to an unmounted input and silently do nothing. The effect now
      expands that section first when `focusField === "exchangeRate"` and
      `!showDatesPayment`, lets the re-render mount the field (the effect
      re-runs on the `showDatesPayment` dependency), then focuses it and
      calls `clearFocusField()`. The ref itself uses the same `as never`
      cast `PartnerPicker.tsx` already uses for its own `inputRef` —
      Gluestack's `InputField` forwards a ref typed against its own props
      instead of the underlying `TextInput` instance. New
      `StepPartner.test.tsx` drives `focusField` through real React state
      (mirroring how `useInvoiceComposer` owns it) and asserts the section
      auto-expands, the input receives focus, and the sequence isn't a
      one-shot — verified the test actually catches the bug by confirming
      it fails against the pre-fix code. `npm run typecheck` and `npm run
      test:unit` green (198 suites / 1116 tests).
- [x] The new exchange-rate `Input` and currency pills in
      `StepPartner.tsx` are ~34px tall on mobile, below the 44px
      tap-target guideline — matches the sizing every other composer
      `Input` already uses, and the currency-selector tap-target work is
      already filed separately (see item 8 above); listed here only so
      the exchange-rate field isn't missed when that item is picked up.
      (2026-09-15 ship review of slice/non-huf-invoice-exchange-rate-nav-xml,
      ux)
      **Shipped** (`slice/exchange-rate-input-tap-target-mobile`,
      2026-09-21). The currency pills were already at 44px from
      `slice/invoice-flow-tap-targets-44px` — this slice adds a
      regression guard for them (pre-existing `StepPartner.test.tsx`
      coverage now double-checked green) and fixes the real finding: the
      exchange-rate field is one of **156** `<Input` call sites across the
      app, and `inputStyle`'s base was `h-9` (fixed 36px), not a
      per-call-site class. Added `TAP_TARGET_H` ("h-11") to
      `lib/ui/tap-target.ts`, derived `TAP_TARGET_ICON_BOX` from it, and
      used it in `components/ui/input/index.tsx`'s `inputStyle` base
      (now exported, with a `tva()`-zero-args wrapper matching
      `buttonStyle`'s). Every `Input` in the app — composer fields,
      settings forms, search boxes — is now ≥44px by construction. Also
      fixed the two 36px date controls in the same collapsed section as
      the exchange-rate field (`DateInput.tsx`'s web branch,
      `date-field/index.web.tsx`) and `LineItemRow.tsx`'s unit pill
      (line ~119, kept in step with the quantity input beside it); the
      delete control (`h-9 w-9` + `hitSlop={8}`) was left as-is by design.
      No `lib/tax/`/`lib/nav/`/`lib/m2m/` or marketing changes, no new
      i18n keys, no schema change. New/extended tests:
      `lib/ui/tap-target.test.ts`, `components/ui/input/tap-target.test.ts`
      (new), `components/invoices/composer/DateInput.test.tsx` (new — the
      file had no test before), `components/ui/date-field/DateField.test.tsx`,
      `components/invoices/composer/LineItemRow.test.tsx`. `npx tsc
      --noEmit` and `npm run test:unit` (219 suites / 1431 tests) green.
      Plan: `docs/plans/2026-09-21-exchange-rate-input-tap-target-mobile.md`.
- [x] The new `invoices.document.exchangeRate` /
      `exchangeRateValue` / `vatInHuf` i18n keys
      (`lib/i18n/locales/en.ts`, `hu.ts`) were unused by
      `lib/invoices/preview-html.ts` / `generate-pdf.ts` at ship time — **by
      design**, not a bug: those renderers were still the pre-branding,
      all-English versions (`slice/hungarianize-brand-invoice-preview-pdf`
      had not landed on `main` yet), and the plan's own rebase note
      (`docs/plans/2026-09-15-non-huf-invoice-exchange-rate-nav-xml.md`,
      "Rebase note") directed using `formatCurrency` + hardcoded English to
      match the file's then-current state, with the new keys wired in once
      this slice was rebased onto the landed branding slice.
      **Resolved 2026-09-15**: wired in while merging this slice with the
      landed branding slice — both `document.exchangeRate` /
      `exchangeRateValue` and `document.vatInHuf` are now read by
      `preview-html.ts`'s exchange-rate note and `generate-pdf.ts`'s forint
      VAT line. Also fixed a duplicate `document:` object-literal key this
      merge would otherwise have introduced in `hu.ts`/`en.ts` (the
      branding slice and this slice each added their own `invoices.
      document` block at a different point in the file).
- [x] Check-then-act race lets the same díjbekérő be converted twice
      despite the 409 guard — `convert+api.ts` calls
      `findExistingConversion(...)` then, only if null,
      `convertProformaToInvoice(...)`: two sequential DB calls with no
      transaction. `drizzle/0002_dijbekero-convert-to-invoice.sql` adds
      only a plain btree index and an FK, no unique constraint, so two
      near-simultaneous POSTs (double-click, two tabs) can both pass the
      check and both insert. Mirrors an existing accepted risk pattern
      already in the codebase (`storno+api.ts` has the identical
      check-then-act shape with no transaction), and the result is only
      an extra draft, not a burned invoice number (per AC8) — annoying,
      not a compliance/financial-integrity break. Fix: wrap check+create
      in a transaction, or add a partial unique index on
      `(user_id, converted_from_invoice_id) WHERE status <> 'cancelled'`
      and catch the violation as the 409 path — consistent with fixing
      the same latent gap in storno.
      (2026-09-15 ship review of slice/dijbekero-convert-to-invoice-impl,
      acceptance)
      **Resolved 2026-09-18** (`slice/dijbekero-proforma-to-invoice-flow`):
      added the partial unique index
      `invoice_converted_from_live_unique_idx` on
      `(user_id, converted_from_invoice_id) WHERE converted_from_invoice_id
      IS NOT NULL AND status <> 'cancelled'` (`drizzle/0003_dijbekero-
      double-conversion-guard.sql`, additive only — no DROP/ALTER/rename)
      as the DB-level backstop, a new pure `isUniqueViolation()` classifier
      (`lib/db/unique-violation.ts`), and a try/catch in `convert+api.ts`
      that, on the violation, re-runs `findExistingConversion` and returns
      the identical 409 `{ code: "alreadyConverted", invoice }` — or
      rethrows if the winner is no longer live. A route test fakes the
      `23505` race and asserts a 409, never a 500. The identical race in
      `storno+api.ts` is still open — separate item, not touched here.
- [x] AC20 (the "Kapcsolódó bizonylatok" card renders
      `convertedTo`/`convertedFrom` and navigates) has no automated test
      covering the rendered links or a click-through, and the plan's
      required manual-verification note (§5.4: "verifying the screens by
      hand at both breakpoints (§9). Note the manual check results in the
      PR body.") is missing from the shipped commit.
      `__tests__/screens/invoice-detail.test.tsx`'s AC17-19 cases all pass
      `convertedFromInvoice: null`, and only one case (AC18) populates
      `convertedToInvoices`, but even that only asserts the primary
      button's label/onPress, never the links card's rendered
      `t("invoices.links.convertedFrom"/"convertedTo")` text
      (`app/(app)/invoices/[id]/index.tsx` ~430-443) or navigation through
      those rows. Fix: add a test case with a populated
      `convertedFromInvoice` and a `convertedToInvoices` entry, asserting
      the rendered link text and onPress navigation both directions; or,
      if kept manual, record the by-hand verification (both breakpoints)
      in the PR body as the plan requires.
      (2026-09-15 ship review of slice/dijbekero-convert-to-invoice-impl,
      acceptance)
      **Resolved 2026-09-18** (`slice/dijbekero-proforma-to-invoice-flow`):
      `__tests__/screens/invoice-detail.test.tsx` gained a case with a
      populated `convertedFromInvoice` asserting the rendered
      `invoices.links.convertedFrom` row and that pressing it navigates via
      `router.push` to the source díjbekérő's detail route, plus a case
      with two `convertedToInvoices` (one live, one cancelled) asserting
      both rows render with their distinct i18n keys and pressing the live
      row navigates to it.
- [x] Redundant nested `runAction("convert", ...)` on the primary convert
      button in `app/(app)/invoices/[id]/index.tsx`: `primaryOnPress`
      wraps `handleConvert` in `runAction("convert", ...)`, but
      `handleConvert` itself already calls `runAction("convert", ...)`
      internally — double `setBusy`/`setMessage`/try-catch. Every other
      self-wrapping handler on this screen (`handleDelete`,
      `handleStorno`, `handleCorrection`, `handleMarkPaid`,
      `handlePaymentLink`) is invoked bare from its `onPress`, and every
      externally-wrapped one (`handleSend`, `handleDuplicate`,
      `handleDownloadPdf`) has no internal `runAction` — `handleConvert`
      is the only handler doing both. Fix: call `() => void
      handleConvert()` directly instead of re-wrapping it.
      (2026-09-15 ship review of slice/dijbekero-convert-to-invoice-impl,
      acceptance)
      **Resolved 2026-09-18** (`slice/dijbekero-proforma-to-invoice-flow`):
      `primaryOnPress` now calls `() => void handleConvert()` directly;
      `runAction("convert", ...)` appears exactly once in the file, inside
      `handleConvert` itself — matching every other self-wrapping handler
      on the screen.
- [x] "Kapcsolódó bizonylatok" renders a cancelled prior conversion
      identically to a live one —
      `app/api/invoices/[id]/links+api.ts`'s
      `findInvoicesReferencing(userId, "convertedFromInvoiceId", id)`
      applies no status filter, and
      `app/(app)/invoices/[id]/index.tsx` (~437-443) renders every result
      with the same `invoices.links.convertedTo` text and no status chip,
      even though `liveConversion` elsewhere in the same file already
      distinguishes `status !== "cancelled"`. After a stornó-then-reconvert
      cycle this shows two visually identical link rows. Fix: filter
      cancelled entries out of the rendered list, or attach a status
      indicator per row.
      (2026-09-15 ship review of slice/dijbekero-convert-to-invoice-impl,
      ux)
      **Resolved 2026-09-18** (`slice/dijbekero-proforma-to-invoice-flow`):
      kept every row (no filtering, so the history stays visible) but
      distinguished them textually — a `status === "cancelled"` row now
      renders `invoices.links.convertedToCancelled` ("...(sztornózva):
      {{number}}" / "...(cancelled): {{number}}") instead of the plain
      `invoices.links.convertedTo`, per the plan's UX note to use copy, not
      a new colour, in this plain-list card.
- [ ] `docs/loop-queue.md`'s fix-round-2 note (above, "folyamatban
      (slice/dijbekero-convert-to-invoice)") says "**PR merged 2026-09-15.**
      Fix-round-2 (`slice/dijbekero-proforma-to-invoice-flow`, 2026-09-18)
      closed F1-F4 ..." — claiming the PR merged on 2026-09-15, three days
      *before* the 2026-09-18 fix-round-2 work it goes on to describe, and
      this branch is in fact still unmerged/under review as of 2026-09-18.
      Fix: reword to something like "**PR opened 2026-09-18, pending
      review.** Fix-round-2 ... closed F1-F4 ..." and let the Ship phase
      add the actual merge note once it merges, consistent with CLAUDE.md's
      rule that Ship (not the implementer) records merges.
      (2026-09-18 ship review of slice/dijbekero-proforma-to-invoice-flow,
      acceptance)
- [x] AC14's screen-level wiring (`menuItemsFor`/`handleOpenExisting` swap
      in `app/(app)/invoices/index.tsx`) has no dedicated test with a
      non-empty `convertedProformaIds` map — the only test touching that
      screen (`__tests__/screens/app-pages.smoke.test.tsx`) adds
      `convertedProformaIds: {}` to the `useInvoices` mock and only asserts
      the screen renders. The label swap
      (`invoice.documentType === "proforma" && convertedProformaIds[invoice.id]`
      → `invoices.convert.openExisting`) and `handleOpenExisting`'s id
      lookup → `router.push(routes.invoiceDetail(existingId))` are manually
      verified correct by reading the code, but are exercised only through
      `InvoiceCard.test.tsx`/`InvoiceListTable.test.tsx` with hand-supplied
      props, never through this screen's own id-mapping logic with a
      populated map. Fix: add a case to `app-pages.smoke.test.tsx` (or a new
      screen test) mocking `useInvoices` with a non-empty
      `convertedProformaIds` map, asserting the swapped label and correct
      navigation target.
      (2026-09-18 ship review of slice/dijbekero-proforma-to-invoice-flow,
      ux)
- [x] `InvoiceListRow`'s converted badge (`components/invoices/InvoiceListRow.tsx`
      ~56-65) is not gated on `documentType`, unlike `InvoiceCard.tsx`
      (~106: `invoice.documentType === "proforma" && converted`) — it
      renders whenever the `converted` prop is true, with no proforma
      check. Currently safe only because the sole caller
      (`invoices/index.tsx`'s `convertedProformaIds`, built exclusively from
      proforma rows per AC11/AC12) guarantees `converted` is never true for
      a non-proforma row — an implicit, untested invariant at this
      component's own boundary; `InvoiceListRow.test.tsx`'s AC17 negative
      case uses `documentType: "proforma"` with `converted` omitted, not a
      non-proforma row with `converted=true`. Fix: either add the same
      `documentType` guard inside `InvoiceListRow` for defense-in-depth, or
      add a test asserting a non-proforma invoice with `converted=true`
      does not render the badge.
      Done: the component moved to `components/lists/InvoiceList.tsx`
      (`InvoiceNumberCell`); the badge is now gated on
      `documentType === "proforma"` and covered by a test.
      (2026-09-18 ship review of slice/dijbekero-proforma-to-invoice-flow,
      ux)
- [ ] The branch this shipped from was 2 commits stale behind `main`
      (missing the desktop sidebar collapse redesign,
      `components/navigation/AppSidebar.tsx`) at review time — cosmetic
      only, since the slice branch never touched that file, so a normal
      merge/rebase onto `main` resolves cleanly with no conflict; only a
      careless manual overwrite would regress it. No action needed beyond
      the normal rebase-before-merge habit.
      (2026-09-15 ship review of slice/dijbekero-convert-to-invoice-impl,
      ux)
- [ ] Branch was cut from a stale `main` (2 commits behind), not the current
      tip — verified directly: `git merge-base main
      slice/pdf-invohub-brand-mark` == `958bd89` while `main`'s tip was
      `7f82812`, two commits ahead (`7403879` "Plan:
      pdf-invohub-brand-mark", `7f82812` "Replace app icon/favicon..."). The
      three-dot diff against the merge-base matches the 12 plan-listed files
      exactly; the noisy two-dot `main..slice` diff (6 icon PNGs,
      `LandingSections.tsx`, a deleted plan doc) is purely a stale-base
      artifact. `git merge-tree <merge-base> main slice` produced zero
      conflict markers, so a normal merge/rebase applies cleanly and won't
      revert the icon or plan-doc commits. No code fix needed — Ship should
      `git fetch`/rebase or merge normally rather than trusting a raw
      `main..slice` diff at face value.
      (2026-09-16 ship review of slice/pdf-invohub-brand-mark, acceptance)
- [x] Footer attribution text stays at pre-existing low contrast (~3.17:1)
      after gaining the mark — `lib/invoices/preview-html.ts`'s `.footer`
      rule keeps `color: #8a90a6; font-size: 0.78rem` unchanged by this
      slice (only `display:flex`/alignment/gap and a `.footer svg{flex-
      shrink:0}` rule were added, plus inserting `brandMarkSvg({size:20})`
      before the label span). Computed contrast of `#8a90a6` on white ≈
      3.17:1, below WCAG AA's 4.5:1 for normal-size text (12.48px doesn't
      meet the "large text" threshold). Confirmed visually in
      `docs/audits/loop/2026-09-16-pdf-invohub-brand-mark/screens/
      desktop-ux-preview-with-company-footer.png` — the mark's own navy/
      cornflower inks are high-contrast on their own, only the accompanying
      text is dim. Optional polish, not a blocker: on a future touch of this
      file, darken `.footer` text color (e.g. toward `#6b7280`/`#5b6178`).
      (2026-09-16 ship review of slice/pdf-invohub-brand-mark, ux)
      Fixed: `docs/plans/2026-09-21-pdf-footer-attribution-contrast.md` —
      new `lib/theme/contrast.ts` (WCAG 2.x `relativeLuminance`/
      `contrastRatio`) + `lib/invoices/document-ink.ts` (`documentInk`/
      `documentSurfaces` token module) route the footer attribution, the
      mobile stacked-table `td::before` labels, and the PDF footer strip
      (`generate-pdf.ts`'s `footerText`/`pageIndicatorText`, plus
      `pdf-brand-mark.ts`'s `drawBrandLockup`) through one shared
      `documentInk.muted` (`#5b6178`, 6.13:1 on paper) instead of the old
      `#8a90a6` (3.17:1) / `#666666`. Colour-only; no i18n keys, no
      `db/schema.ts` change, no rendered string change.
      (2026-09-21 slice/pdf-footer-attribution-contrast)
- [x] AC6 unit test cannot actually exercise a real listener leak — the two
      "notes continuation listener cleanup (AC6)" tests in
      `lib/invoices/generate-pdf.test.ts` (lines 740-756) assert
      `mockDocs[0].listenerCount('pageAdded')` is 0 after
      `generateInvoicePdf()`, but the jest.mock factory's `addPage()`
      (~lines 146-149) is a no-op and `text()` (~lines 199-205) never calls
      `addPage()` or emits `'pageAdded'`, so the mock never fires the event
      this feature is built around. In `lib/invoices/generate-pdf.ts`
      (lines 747-756), `doc.on('pageAdded', onNotesPageAdded)` is paired
      with `doc.off('pageAdded', onNotesPageAdded)` inside a `finally` block
      that runs unconditionally regardless of whether `pageAdded` ever
      fired — so this test would pass identically whether the on/off
      pairing were implemented correctly or removed/broken entirely. The
      real pdfkit-backed `generate-pdf.integration.test.ts` exercises real
      pagination for AC1/2/3/7/8, but no test (mock or integration) asserts
      zero leaked listeners against a document where `'pageAdded'` actually
      fired. Optional hardening: add a real-pdfkit assertion in
      `generate-pdf.integration.test.ts`, e.g.
      `doc.listenerCount('pageAdded') === 0` on the real document returned
      via the recorded-doc helper, for an invoice whose notes actually
      paginate, so AC6 is verified against real pagination rather than only
      a mock that never emits the event.
      (2026-09-21 ship review of slice/pdf-broken-pagination-blank-page,
      acceptance)

- [~] folyamatban — PR for human sign-off (slice/tax-audit-data-export)
      **Adóhatósági ellenőrzési adatszolgáltatás** (23/2014. (VI. 30.) NGM
      rendelet 8. § (1) c), 11/A. §): built-in export of issued invoices by
      date range or invoice-number range, in the decree's 3. melléklet XML
      schema (NAV `23_2014_szamlasema.xsd`, saved under
      `lib/invoices/tax-audit-export/schema/`). Replaces the old CSV
      "Adóellenőrzési export", which was not in the prescribed format and
      also exported drafts/proformas. TAX/LEGAL-GATED: the field mapping
      (teljdatum = issue date, single-line address in kozterulet_neve,
      HUF-only adoertek on foreign-currency invoices, exempt rows at
      adokulcs 0, no EV nyilvántartási szám) needs owner / tax-professional
      sign-off before merge.
### Redesign 2026-11 follow-ups (shipped 2026-11-04, PR #96)

- [x] **Desktop deep link / reload of a Beállítások subpage lands on Céges
      profil.** Reproduced in dev (`expo start --web`, 1440 wide): loading
      `/settings/billing` or `/settings/pdf` directly is replaced by
      `/settings` (a navigation-state change, `onStateChange` → `replace`),
      and the wide settings frame then redirects to `/settings/company`.
      Clicking the menu works, and so does a 375 wide load. Stabilising
      `<Slot/>` in `AppShell` and `settings/_layout` did NOT fix it, so the
      cause is elsewhere. It is not yet checked on the production build
      (no automated prod login).
- [ ] **Authenticated web E2E specs describe the old UI** (`e2e/web/dashboard.spec.ts`
      and the other signed-in specs). CI skips them because it has no
      E2E_TEST_* secrets, so nothing goes red, but they no longer match the
      redesign: no create buttons on Főoldal, KPI strip on Számlák, "Fizetésre vár".
      Rewrite them against `docs/design/redesign-2026-11/SPEC.md`.
- [ ] **Owner decisions still open from the redesign:**
      - Keep the "KIÁLLÍTVA" chip on issued invoices?
      - Freeze the own logo in the appearance snapshot before logo upload ships.
      - The buyer tax number is always printed on the new invoice layouts.
      - Status filter is single-choice, because the API takes one status.
      - Főoldal has no quarter switcher and no NAV-resend or reminder buttons.

- [x] **Own logo upload on invoices** — PNG/JPEG/SVG up to 500 KB, preview /
      replace / remove in Settings > Számla testreszabása, drawn on the invoice
      PDF (the same PDF is the preview and detail view). Stored in the existing
      `company.logo_url` column as a validated data: URI (no migration).
      `POST/GET/DELETE /api/company/logo`, magic-byte sniffing, SVG reject
      list (`lib/companies/logo-validation.ts`). `PUT /api/companies` no longer
      accepts `logoUrl`; the PDF renderer never fetches a URL. Shipped on
      `feat/invoice-logo-upload`; the settings block is deliberately minimal
      (design pass to follow). Open: SVG is not drawn in the PDF (pdfkit; falls
      back to the monogram) and native has no file picker dependency yet.

### Owner feedback 2026-11-06 (screenshots of Főoldal and Új számla, desktop)

Planned 2026-11-06; scheduled to start 2026-11-07 afternoon, one item at a
time, one Sonnet builder per item, one branch + PR per item. Dóri's design
(`docs/design/redesign-2026-11/`) stays the baseline for every layout call.
Order = execution order (bugs first).

- [x] **Composer partner dropdown overlaps and sits under the form.** On
      Új számla (desktop), typing in "Partner neve vagy adószáma" opens the
      suggestion list *behind* the "A partner adatai" card, and its
      "Nincs találat" row is drawn on top of the "Vagy: Másolás korábbi
      számlából" link (`components/invoices/composer/StepPartner.tsx`,
      `CopyFromInvoice.tsx`). Fix: the list is an overlay above everything
      in the composer (portal / anchored popover, correct z-order on web),
      and the copy-from link sits below the field, never under the list.
      Test: render test for order/visibility; check at 1440 and 375.
- [x] **E-mail preview has no body text.** Beállítások → E-mail szerkesztő
      (`app/(app)/settings/templates.tsx`, `components/email/EmailPreview*.tsx`)
      shows the subject/frame but not the template body. The preview must
      render the same body the sent e-mail would (placeholders filled with
      sample data). Test the preview with a body containing placeholders.
      Done: the body was fixed by a120ede (frame height) + 416dfb8 (same
      renderer as the sender). Guarded by `e2e/web/email-preview.spec.ts`
      (mocked API, body + live update while typing, desktop + mobile) and
      `components/email/EmailPreview.test.tsx` (native text preview).
- [x] **Sidebar: real logo, collapsed alignment, toggle position, long
      account names.** (`components/navigation/AppSidebar.tsx`,
      `AccountMenu.tsx`/`AccountAvatar.tsx`)
      - Top-left shows the real InvoHub mark + wordmark (the brand mark from
        `components/marketing/BrandLogo.tsx`), not the blue placeholder square.
      - Collapsed (72px): every icon (logo, new-invoice button, nav rows,
        secondary rows, account avatar) is centred on the same vertical axis;
        the collapse/expand toggle sits **below the logo**, not beside it.
      - Account button: the billing-account name wraps to at most 2 lines,
        then ellipsis (web `line-clamp-2`, native `numberOfLines={2}`); the
        tax number stays one line.
      Tests: AppSidebar collapsed/expanded render tests, name clamp.
- [x] **Főoldal: "Következő lépések" as the third column of the top row.**
      At wide widths (≥1100 container) the top row is Kintlévőség |
      Beérkezett fizetések + Becsült fizetendő ÁFA | Következő lépések, so
      the next-steps card no longer sits alone on its own row. Below that it
      stacks as today. (`app/(app)/dashboard*`, `components/dashboard/*`).
      Test: layout test at wide/narrow widths.
- [x] **Invoice appearance: drop "Korábbi", default "Letisztult".** The
      Számla testreszabása picker (`app/(app)/settings/pdf.tsx`) offers only
      Letisztult / Sávos / Keretes; a new account and an account still on
      `legacy` get **Letisztult** for new invoices. Already issued invoices
      keep their frozen look: the `pdf_template_snapshot` (and invoices
      issued before snapshots existed, which render `legacy`) must not
      change — the legacy renderer and its golden test stay. Change the
      `invoice_pdf_template.layout` default to `clean` (additive
      `ALTER … SET DEFAULT`, no data rewrite); treat a stored `legacy`
      template as `clean` when rendering drafts/new invoices. Tests:
      picker options, default, legacy template → clean for new invoices,
      issued-invoice snapshot unchanged, golden test still green.
- [x] **Partner suggestions from past invoices, with the usual settings
      prefilled.** In the composer partner field, suggest partners you have
      already invoiced (most recent / most frequent first, matching name or
      tax number while typing; also show the top few on focus). Picking one
      fills the partner block **and** what you usually set for them, taken
      from their most recent issued invoice: currency, document language,
      payment method, payment term (days), VAT rate / AAM-type exemption,
      and optionally the last line items (offered as "Előző tételek
      betöltése", not silently added). Every prefilled value stays
      editable; dates are always today-based, never copied; the MNB rate is
      fetched for the new date. Needs a read-only endpoint (e.g.
      `GET /api/clients/suggestions?q=`) scoped to the active billing
      account. Tests: endpoint scoping + ranking, prefill mapping, hook,
      composer interaction.
- [x] **Developer API documentation.** A public, readable page for
      integrators (e.g. `/developers`, in the public-page design) generated
      from or kept in sync with `docs/external-api.md`: authentication with
      API keys (where to create them: Beállítások → API kulcsok), base URL,
      errors, rate limits if any, and every `/api/v1` endpoint that really
      exists (`app/api/v1/**`: invoices incl. finalize/send/storno/modify/
      mark-paid/pdf/nav/convert, clients, products, exchange-rates) with
      request/response examples and curl snippets. Verify each documented
      field against the route code; document only what ships (no future
      endpoints, NAV production stays "test/demo" wording as in the app).
      Link it from the API kulcsok settings page and the landing footer.
      hu + en. Tests: route + navigation tests, a test that every
      documented endpoint path exists under `app/api/v1`.
      _Shipped: public `/developers` page (`components/marketing/DeveloperDocs.tsx`,
      data in `lib/developers/api-reference.ts`, drift test against `app/api/v1/**`),
      linked from the API kulcsok settings page and the landing footer._

### Owner spec 2026-10-21 — remaining items (checked against main 2026-11-03)

Positioning: a simple, easy-to-use invoicer whose edge is expat-friendly
operation; no future features in marketing (bevallás, adótervezés, bank
matching, M2M). Every point of the spec was checked against `origin/main`
(c7af2c4). Already shipped: "+ Új nyugta" next to "+ Új számla" on the
dashboard, net/gross unit price, line-item remark, big "Kiállítás" CTA,
every currency with a current MNB rate (HUF/EUR/USD/GBP first) with the
MNB rate auto-filled, invoice prefix, remembered partners/products with
suggestions, receipt with a system-assigned strict number and no customer
name, receipt currency/language/VAT like the invoice, tax profile
(KATA/átalányadó/VSZJA/TAO/KIVA, ÁFA AAM/havi/negyedéves/éves, HIPA
sávos/általános) and billing defaults in Beállítások, multiple billing
accounts + accountant invite/roles, Adatexport, bulk upload from a
one-row-per-document CSV/Excel (#85–#93). Still open:

- [x] **Új számla: partner details and dates/payment visible by default** —
      decided by the owner 2026-11-03: Dóri's redesign wins
      (`docs/design/redesign-2026-11/`); "Dátumok és fizetés" stays a
      one-line summary with "Módosítás". Not to be built.
- [x] **Dashboard "+ Új nyugta" next to "+ Új számla"** — decided by the
      owner 2026-11-03: Dóri's redesign wins; the page header has no create
      buttons, and receipts start from the split "+ Új számla ▾" button
      and the phone "Új" tab.
- [ ] **Document language de / fr / es for invoices, proformas
      (díjbekérő) and advance invoices (előlegszámla).** `DOCUMENT_LANGUAGES`
      (`lib/companies/billing-settings.ts`) already lists them, but
      `toDocumentLocale` (`lib/invoices/document-labels.ts`) falls back to
      English, so a German/French/Spanish invoice currently prints in
      English. Needs de/fr/es document label sets (PDF + HTML + e-mail).
      LEGAL-GATED: VAT-exemption/reverse-charge wording in a foreign language
      needs owner sign-off (the English wording is also still pending).
- [ ] **BLOCKED — VAT rates taken from the Számlázz.hu settings, including
      OSS rates.** `VAT_RATES` (`lib/invoices/vat.ts`) only has 0/5/18/27.
      Needs the owner's Számlázz.hu VAT list with sources; never hardcode an
      unverified rate. TAX-GATED, needs sign-off.
- [ ] **BLOCKED — receipts submitted to NAV via API in production.** The
      eNyugta flow runs in demo/test mode (`lib/nav-receipt/`); there is no
      verified NAV production eRECEIPT host, so production stays refused
      (`production_not_supported`). NAV-PRODUCTION-GATED.
- [ ] **Landing (and the app UI) in German, French and Spanish** — after
      hu + en (the owner said hu + en is enough for the first round). Every
      new locale needs a `lib/i18n/locales/<lang>.ts` with key parity and
      the language picker extended; landing copy still has no
      future-feature claims.
- [x] **Recurring invoices (ismétlődő számlázás)** — shipped in PR #152
      (core: templates, schedule, daily cron → drafts) and PR #159 (screen,
      entry points, missed-runs). Original request by the owner
      2026-11-05; nothing exists yet (no table, route or cron). Today a
      monthly retainer has to be re-created by hand or with "Másolat".
      Scope for v1: save an issued invoice (or a draft) as a recurring
      template with a partner, line items, currency, language, payment
      method/terms and a schedule (monthly / quarterly / yearly, start date,
      optional end date or count); a daily cron (next to
      `/api/reminders/run` in `vercel.json`) turns every due template into a
      **draft** invoice and notifies the user, who reviews and issues it as
      usual — so numbering, the MNB rate on the issue date, the teljesítés
      date per period and NAV submission all stay on the existing issue
      path. A list of templates (pause / edit / delete, next run date) under
      Számlák, in Dóri's list pattern. Tests: schedule maths (month-end,
      leap year, end date), idempotent cron (never two drafts for one
      period), billing-account scoping. Additive migration only.
      NAV-GATED: **automatic issuing** (draft → issued → NAV without a
      human click) is out of v1 and needs explicit owner sign-off before it
      is built; so does any default teljesítés-date rule for a recurring
      period (see the MNB fulfillment-date decision of 2026-09-22).

### Research refill 2026-09-21 (market/NAV research, product strategist)

- [~] needs sign-off (PR) — **Teljesítés dátuma is not a real field — NAV
      gets the issue date instead** (needs tax/legal sign-off). The composer collects it
      (`components/invoices/composer/useInvoiceComposer.ts`,
      `StepPartner.tsx`) but `composeInvoiceNotes` in
      `lib/invoices/client-form-fields.ts` only appends it to `notes` as the
      text line `Teljesítés: …`; there is no column on `invoice`
      (`db/schema.ts`), no field on `Invoice` (`lib/invoices/types.ts`), and
      `lib/nav/invoice-xml.ts` therefore falls back to
      `invoice.invoiceDeliveryDate ?? invoice.issueDate`, so every submitted
      `<invoiceDeliveryDate>` is really the issue date. Teljesítés is a
      mandatory Áfa tv. 169. § field, it is the date the AAM értékhatár is
      measured against, and NAV's 2026-01-01 validation set adds warnings
      when a correction moves the performance date. Add an additive nullable
      column + domain field, thread it through create/PATCH/`lib/invoices/
      create-from-payload.ts`, the PDF/preview, and the NAV XML; keep the
      `issueDate` fallback only for legacy rows.
      **Built, PR open for human sign-off** (`slice/invoice-fulfillment-date-persist-nav`,
      2026-09-21): additive `fulfillment_date` column
      (`drizzle/0005_invoice-fulfillment-date-persist-nav.sql`,
      ADD COLUMN only) + `Invoice.fulfillmentDate`, read-time legacy-notes
      fallback (`lib/invoices/fulfillment-date.ts`), NAV XML precedence
      `invoiceDeliveryDate ?? fulfillmentDate ?? issueDate`
      (`lib/nav/invoice-xml.ts`), PDF/HTML "Teljesítés kelte" meta segment,
      composer persistence + reload, external-API validation/normalization,
      and duplicate/storno/modify/díjbekérő-conversion carry-over —
      `npx tsc --noEmit` and `npm run test:unit` both green
      (1562 tests). This backlog entry did not yet exist on `main` when
      this slice branched (it lives only in an unmerged sibling branch's
      history, commit `33669d1`); inserted here, already checked off,
      so `main` reflects the shipped state once this PR (tax/legal-gated,
      per plan `docs/plans/2026-09-21-invoice-fulfillment-date-persist-nav.md`
      §8) is merged. Follow-ups noted in the plan's own "Out of scope" —
      line-item unit persistence, the 2026-01-01 NAV validation set, the
      AAM/KATA bevételi keret meter, and notes backfill — are separate,
      not started here.
- [x] Fulfillment-date hint wraps unevenly on desktop; plan's conditional
      fallback not implemented — `components/invoices/composer/
      StepPartner.tsx` lines 229-231 render the `fulfillmentDateHint` Text
      unconditionally inside the first `VStack` (`min-w-[160px] flex-1`),
      sibling to the plain issueDate/paymentDeadline `VStack`s in one
      `HStack space="sm" className="flex-wrap"` (line 225).
      `composer-logic.ts:36` caps the Partner step's form column at 720px
      (`composerDesktopLayout`), and with the card's `p-4` padding and
      `HStack` gap, the three `flex-1` columns land at roughly 220-240px
      each; `hu.ts:300-301`'s `fulfillmentDateHint` (~93 chars, `size="xs"`)
      wraps to multiple lines at that width while its siblings do not grow,
      producing a visibly uneven three-column row. The plan
      (`docs/plans/2026-09-21-invoice-fulfillment-date-persist-nav.md`,
      §7 "UX notes") anticipated this and specified a conditional fallback
      — render the hint below the `HStack` instead of inside the first
      `VStack` if the wrap pushes the deadline quick-pick pills out of
      view — which the shipped code does not implement. Downgraded from the
      fixer's initial "medium": the date/payment section sits inside a
      `ScrollView` (`InvoiceComposer.tsx` lines 174, 207), so the extra row
      height only adds scroll length — the pills stay fully reachable, and
      none of the plan's 14 acceptance criteria mention this hint's desktop
      layout. Cosmetic only: optionally move the hint below the closing
      `</HStack>` per the plan's own fallback guidance.
      (2026-09-21 ship review of slice/invoice-fulfillment-date-persist-nav,
      ux)
      Closed 2026-11-08 as obsolete: StepPartner no longer renders the hint; it now lives as a FormField hint in StepDatesPayment.tsx inside a flex-wrap column with min-w-[260px], so the old three-column layout is gone.

- [~] needs sign-off (PR #130) **NAV `queryInvoiceData` read-back + invoice XML
  pre-validation seam** (NAV-gated). `lib/nav/readback*.ts` reads back what
  NAV stored for a DONE outbound submission and diffs key fields (number,
  date, tax numbers, currency, net/VAT/gross, line count) — stored in
  nullable `nav_submission.readback_*` columns (migration 0016, additive),
  shown on the NAV card. `lib/nav/xsd-validate.ts` `validateInvoiceXml`
  runs structural checks before submission; vendoring the official XSDs
  needs owner approval (see `lib/nav/xsd/README.md`).
- [~] needs sign-off (PR #126): receipt cancellation (nyugta sztornó) —
      `POST /api/receipts/[id]/storno`, strictly numbered cancelling receipt
      with negated lines, original flagged cancelled (additive migration
      `drizzle/0026_receipt-storno.sql`), NAV daily report sends sztornó
      receipts as `modifyingDocument` / `numberOfModifyingDocument`
      (`cancelledCount` column now filled), UI badge + confirm, e-mail title.
      NAV/tax-gated — needs owner sign-off before merge.
### Owner requests 2026-12-05

**Build order** (the owner delegated the sequencing on 2026-12-05: "építsd bele a
sorrendbe és döntsd el"). Max 2 agents at once; Fable designs, Sonnet
builds, Opus reviews.
1. Finish what is running: webshop W1 review fixes, UI-languages review.
2. **Invoice composer redesign, Fable design pass:**
   - PDF-view editing by default: click a part of the invoice to edit it.
   - Every field not yet filled is marked with a red "!" and a box.
   - A switch between the PDF view and the table view, in the composer and
     in Settings.
   - A compact table editor: less empty space, smaller, clearer.
   Then the Sonnet build.
3. **Stripe subscriptions, backend in test mode.** Plans and limits from
   `docs/plans/2026-12-05-pricing-and-stripe.md`, prices as proposed
   (config, easy to change). The Előfizetés screen is designed first.
4. **AI top bar + saved chats + DigitalConto FAQ knowledge.** Fable design,
   then build on the assistant branches.
5. **Bank matching PR 2 (review-queue UI)** and **Partner PR 2 (unified
   search field)**, both designed already.
6. **Video help centre.** Fable: layout plus the 15 video scripts; Sonnet:
   UI with placeholders.
7. **Webshop W2 (WooCommerce plugin)**, then API and plugin documentation.

- [ ] **Invoice composer: PDF-view editing plus a compact table editor.**
      - Opens on the invoice itself (PDF view). Clicking an element (buyer,
        dates, a line, payment, notes) edits it in place.
      - Unedited required fields carry a red "!" and an outline until they
        are filled.
      - A view switch (PDF / table) remembers the user's choice, with a
        default in Settings.
      - The table editor is redesigned by Fable: denser, less whitespace.
      - Design on the Claude Design canvas first.

- [x] **AI top bar + saved chats.** Shipped (`AssistantTopBarField` in
      `AppTopStrip`, `/api/assistant/conversations`). A prompt field on the LEFT of the top bar
      (no breadcrumb); typing there opens the assistant. Multiple saved
      conversations, reopenable from the top bar. Design on the Claude Design
      canvas first; builds on the `feat/assistant-*` branches.
- [ ] **Assistant knowledge from the DigitalConto FAQ.** Source:
      https://digitalconto.hu/faq/ (the owner's company). Curated,
      versioned knowledge file plus retrieval. Answers cite the FAQ entry and
      carry the "tájékoztatás, nem adótanácsadás" disclaimer.
- [ ] **App UI languages ar/fa/es/ru, plus the assistant chat in the user's
      language.** No RTL mirroring ("köztes megoldás"). Invoices stay hu/en
      (de/fr/es invoice languages already built). Machine translations need a
      native-speaker review before launch.
- [ ] **API documentation.** Bring the developer docs up to date with v1,
      including the webshop endpoint (`POST /api/v1/webshop/orders`), scoped
      keys, idempotency and error codes, once W1 ships.
- [ ] **Plugin documentation.** WooCommerce install and setup guide,
      settings reference, checkout behaviour (adószám auto-fill for
      companies only) and troubleshooting. Later: Shopify, UNAS, ShopRenter.
- [ ] **Searchable video help centre ("Súgó / Videótár").**
      - Layout: left table of contents (grouped by topic), large video on the
        right, transcript and step list under it.
      - Full-text search over titles, chapters and transcripts.
      - Prepared with placeholder videos first.
      - First the 15 most important features: plugin setup, issuing an
        invoice, issuing a receipt, and so on. Fable plans the 15 scripts and
        draws the screens on the canvas.

### Owner request 2026-12-04 — webshop plugins + company data import

Plan: `docs/plans/2026-12-04-webshop-plugins-and-company-import.md`. One slice
per PR, one agent at a time. No scraping of e-cégjegyzék / NAV EV lookup —
licensed bulk provider + NAV queryTaxpayer only. Uncertain webshop orders
become drafts, never auto-finalized invoices. No marketing claims until shipped.

- [ ] W1 InvoHub webshop endpoint: `webshop:orders` API-key scope, additive
      `webshop_connection` / `webshop_order_link`, pure order→invoice mapper,
      idempotent `POST /api/v1/webshop/orders`, "Webshopból érkezett,
      ellenőrizendő" draft list (NAV-touching → sign-off PR)
- [ ] W2 WooCommerce plugin MVP in `integrations/woocommerce/` (settings, auto/
      manual invoicing, Action Scheduler retries, HPOS, PDF link; ZIP install;
      PHPUnit + wp-env)
- [ ] W3 WooCommerce checkout adószám field with NAV validation, invoice link in
      e-mail and My account, refund notification (no auto-storno)
- [ ] W4 WordPress.org plugin directory submission (owner's WP.org account)
- [ ] W5 Shopify app (after owner's Shopify Partner account)
- [ ] W6 UNAS + ShopRenter integrations (after owner's partner/API access)
- [ ] C1 Backfill `company_directory` from existing partners' adószám via NAV
      queryTaxpayer (daily cap, companies only; agents demo/test mode only)
- [ ] C2 Provider-agnostic company-data layer (`lib/company/providers/`) with a
      mock provider + nightly bulk import into `company_directory`, companies only
- [ ] C3 Partner field: directory search-as-you-type, "Hozzáadás partnerként",
      opt-out/removal request path
- [ ] C4 Wire the chosen licensed provider (after owner contract + key in Vercel);
      EV data only if the lawyer signs off

### Owner requests 2026-12-05 (from PR 141)

- [ ] **A jogi tervezet és a kód eltérései (2026-12-05, PR „ÁSZF-tervezet”).**
      - A béta-grandfathering jelenleg a regisztráció dátumához kötött, és
        soha nem jár le. Kell egy 2027-06-30-i vége, konfigurálható
        értékként, és előtte 30 nappal értesítés.
      - Az asszisztens auditnaplója eltárolja az eszközök bemenetét és
        eredményét, a tisztítása viszont nincs ütemezve. Kell retenció és
        cron.
      - Fiók megszüntetésekor a cégsor megmarad. A partnerkereső 3. része
        zárja ki a megszüntetett fiókokat.
- [ ] **Adós előellenőrzés utómunkái (#144, adós jóváhagyás után).**
      - AI GYIK: javítani az 1 hibás adatot (a minimum-járulékalap alsó
        határ) és a 6 túláltalánosító szöveget. 2027-01-01-től frissíteni a
        KATA, a költséghányad és az AAM értékhatárát.
      - #134: HO, EAM, NAM, EUFADE, EUE és a különbözeti adózás jelzései;
        a KBAET-validáció száma #67; a KBAUK vevőstátusza és az új
        járműadatok.
      - #135: osztrák 4,9% (2026-07-01-től) és észt 13%. A KBAET-ütközést
        a #134-gyel együtt kell feloldani.
      - eNyugta: az éles host `https://receipt-if.enyugta.nav.gov.hu/v1`
        (spec v1.3). NAV-production gated.

- [ ] **Stripe Checkout: ÁFA és számlázási adatok (adós jóváhagyás kell).**
      - A `app/api/billing/checkout+api.ts` most nem számol fel 27% ÁFA-t,
        és nem kér be címet és adószámot, pedig a DigitalConto díjszámlájához
        mindkettő kell. A Stripe-árak nettók (`tax_behavior` exclusive).
      - Javasolt megoldás:
        - `billing_address_collection: "required"`
        - `tax_id_collection.enabled`
        - `customer_update` (name, address: auto)
        - 27%-os Stripe TaxRate (env `STRIPE_TAX_RATE_HU_VAT`) belföldi
          vevőnél
        - EU-s, közösségi adószámos céges vevőnél fordított adózás, ÁFA
          nélkül, VIES-ellenőrzéssel
        - Opció: Stripe Tax a kézi TaxRate helyett.
      - Kapcsolódik a díjszámla-automatizáláshoz. Élesítés előtt kötelező.

- [x] **Publikus árlap (`/arak`, en: `/pricing`)** (owner, 2026-12-05).
      - Külön nyilvános oldal a négy csomaggal: Ingyenes, Alap, Pro, Üzlet.
      - Havi és éves váltó; a nettó ár mellett a bruttó is (+27% ÁFA).
      - Funkciónként pipás összehasonlító táblázat.
      - A `lib/billing/comparison.ts` leírókat használja, ugyanazokat, mint az
        Előfizetés képernyő; a vizuális minta a vásznon az Előfizetés-tábla.
      - A még nem éles funkció a `lib/features/status` alapján csak
        „hamarosan” jelzést kap, pipát soha (CLAUDE.md marketingszabály).
      - A béta alatti ingyenes hozzáférés jelzése: 2027-06-30-ig, utána
        30 nappal előbb értesítünk.
      - Link a landing fejlécéből és láblécéből; bekerül a sitemapba.
      - Teljes hu/en fordítás.
      - Review: i18n-claims-checker és ux-reviewer.
      - A fizetős csomagok vásárlása csak a Stripe élesítése és az
        ÁSZF-módosítás után nyílik meg. Addig a gomb „Regisztráció” /
        „Hamarosan”.
      - #131 merge után, a main-ről ágazik.
      - Shipped: /arak (PR 192, merged 2026-12-09).

- [ ] **Fizetési oldal a számlához, választható fizetési kapukkal** (owner,
      2026-12-05).
      - **Beállítások → Fizetési kapuk:** a felhasználó egy vagy több kaput
        köthet be a saját fiókjával. Sorrend: Stripe Connect (Standard
        fiók, a pénz közvetlenül az EV-hez megy), Revolut Merchant, Wise
        (fizetési link vagy bankadatok), átutalás MNB QR-kóddal (HU) és
        EPC QR-kóddal (EUR). A SimplePay és a Barion később jön, mert
        szerződést igényel.
      - **Kiállításkor** a kiállító választja ki, mely kapuk jelenjenek meg.
      - **Nyilvános fizetési oldal** (`/pay/<token>`, kitalálhatatlan
        token): számlaösszesítő, PDF, és a fizető választ a felajánlott
        kapuk közül. A link az e-mailben és a PDF-en is szerepel (QR).
      - **Fizetéskor** a szolgáltató aláírt webhookja „fizetve” állapotra
        állítja a számlát; ez pontos egyezés. Az átutalás a bankpárosításon
        megy át.
      - A meglévő `lib/payments/*` stubokat le kell cserélni fiókonkénti
        hitelesítésre: OAuth vagy titkosan tárolt kulcs, soha nem
        platformszintű env-kulcs.
      - **Előtte:** Opus kutatás forrásokkal (Stripe Connect HU, Revolut
        Merchant API, Wise, MNB QR-szabvány), Fable spec és vászon,
        security review, ÁSZF-kiegészítés.
      - Részben kész: Stripe Connect (PR 221, merged 2026-12-10), Barion
        (PR 224). Hátra: Revolut, Wise, MNB/EPC QR, link+QR a PDF-en.

## Phase 2 — Bank data connection & paid/unpaid matching

CSV / camt.053 import ships **before** any live bank/PSD2 connection.
Never auto-finalize an uncertain match — only exact, unambiguous matches
may auto-confirm.

- [x] Pure match candidate scoring (amount / remittance / name / date; no
      auto-finalize unless exact) — `lib/bank-matching/`
Owner override 2026-12-03: Phase 2 may start before the Phase 1 launch gate.
Plan and research: `docs/plans/2026-12-04-bank-integration.md`.

- [x] Bank statement import: camt.053 first, then per-bank CSV (OTP, K&H,
      MBH, Erste, Raiffeisen, UniCredit, CIB, Revolut, Wise), with fixtures.
      Dedupe by bank id or a content hash. Additive tables
      `bank_statement_import` + `bank_transaction` (`source = file | provider`).
- [x] Matching engine wiring: run `lib/bank-matching` on import. Auto-mark
      paid only on an exact, unambiguous match (amount + currency, invoice
      number in the remittance, a single open invoice). Everything else goes
      to the review queue; partial or over-payments never auto. Additive
      `bank_match` table (decision, who, when).
- [x] Review UI: Számlák → "Banki kivonat" (upload, transactions,
      "Párosításra vár (N)"), a one-click Ez az / Nem ez decision, and a
      Főoldal next-steps card.
      Shipped in release PR 131 (2026-12-05); mocked-API Playwright flow
      `e2e/web/bank.spec.ts` added 2026-12-08. Open, pending merge as of
      2026-12-08: PR 183 (typo'd invoice number as a review-only reason),
      PR 187 (other-currency hint instead of FX matching; owner decision: no
      cross-currency confirm in v1).
- [ ] Verified per-bank CSV mappings from real anonymized exports (OTP, K&H,
      MBH, Erste, Raiffeisen, UniCredit, CIB) + fixtures + `detect` headers.
      Today the seven HU banks share one unverified generic header set
      (`lib/bank-import/csv/mappings.ts`, `TODO(needs-sample-file)`).
- [ ] **Owner:** request quotes from Salt Edge and Enable Banking (HU bank
      list incl. business/EV accounts, price per connection, consent
      lifetime). Sign the contract + DPA. Get the lawyer's answer on the
      operating model (under the provider's licence) and the privacy/ÁSZF
      update. Add the provider keys to Vercel yourself.
- [ ] Live connection (after the owner item above): provider-agnostic
      `lib/bank/providers/*` interface with a mock provider first; encrypted
      consent tokens; daily sync cron with failure alerting; a consent-expiry
      reminder 7 days ahead; security review before any real provider goes
      live; owner-account-only flag until legal is done. No marketing claim
      until shipped and gated.
- [ ] Own MNB AISP registration — not now; revisit only if provider fees
      exceed the cost of holding the registration (see plan §4).

## Phase 3 — EV tax calculator

Launch gate: Hungarian tax-professional validation against regression
fixtures. Never hardcode a tax figure nobody has sourced and verified.

- [ ] Tax rules versioning scaffolding — `lib/tax/rules/<year>.ts` per
      `.claude/skills/ev-tax-rules/SKILL.md` (sourced, dated, confidence-
      tagged figures; TODOs instead of guesses)
- [ ] Calculator UI with explainable output and the required "estimate,
      not tax advice" disclaimer in both `hu.ts` and `en.ts`
- [ ] Tax-professional validation of the rule files and regression
      fixtures — human sign-off, tracked here as its own checkbox, not
      assumed once the code exists
- [ ] Real incoming (költség)számla feature — the `incoming_invoice` table
      and `GET /api/nav/incoming` exist but the only writer is a hardcoded
      stub (`lib/nav/client.ts` `fetchIncomingInvoices`), now dev-gated
      (see `docs/decisions/2026-09-21-no-incoming-invoice-screen-yet.md`).
      Doing this properly needs OSA `queryInvoiceDigest` with
      `invoiceDirection: INBOUND` + `queryInvoiceData` against the **test**
      environment, XML→row mapping, pagination, and/or a manual
      cost-invoice entry form, then a screen and a nav entry. Filed under
      Phase 3 rather than Phase 1 because its primary consumer is
      költségelszámolás (input-VAT / cost accounting for the EV tax
      calculator) — a real outgoing-invoicing screen for something the
      user issues doesn't apply here; this is exclusively cost-side data
      that only becomes useful once there's a tax calculation to feed.

## Phase 4 — NAV M2M tax-return submission

Launch gate: threat model, load testing, NAV failure/recovery
verification, and legal review before any marketing copy claims InvoHub
replaces an accountant.

- [ ] M2M tax-return submission wiring beyond the current Adózó API
      exploration (`lib/m2m/`) — idempotent submission, signed webhooks,
      retry/dead-letter handling, audit logs
- [ ] Clarify and implement the power-of-attorney (meghatalmazás) flow
      required for InvoHub to submit on behalf of an EV — this is a legal
      prerequisite, not just an API credential
- [ ] Legal review of any copy claiming InvoHub replaces an accountant —
      required before that claim can appear anywhere, including marketing
