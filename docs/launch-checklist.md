# InvoHub launch-readiness checklist (indulási ellenőrzőlista)

State as of 2026-12-05, `origin/main` at `f1c3d60`. Gates come from `CLAUDE.md`,
`docs/product-roadmap.md` and `docs/tdd-phases.md`; the backlog is `docs/loop-queue.md`.
Nothing here is a tax or legal conclusion. Anything unverified is a `TODO` naming who must verify it.

**Owner types:** ENG = engineering · NAV = NAV test-environment certification ·
TAX = Hungarian tax professional (adótanácsadó) · LAW = lawyer / DPO (ügyvéd) · OWN = owner decision.

**An item closes only with its evidence:** a test file on `main`, a dated report under
`docs/audits/`, or a merged sign-off PR. "Code exists on a branch" closes nothing.

## 1. Gates per feature area

### 1.1 Core invoicing + NAV Online Számla (Phase 1)

- [ ] **ENG/TAX** Mandatory fields and AAM/TAM/fordított adózás wording checked against Áfa tv. 169. §.
      Evidence: `feature-auditor` report in `docs/audits/<date>/` + TAX sign-off PR.
- [ ] **NAV** OSA round trip in the `test` environment: `manageInvoice` then `queryInvoiceData` read-back
      matches what was sent (queue item "NAV OSA round-trip verification").
      Evidence: `lib/nav/readback.test.ts`, `lib/nav/real-client.invoice-data.test.ts` (branch
      `feat/nav-readback-xsd-check`) + a dated test-environment run log in `docs/audits/`.
- [ ] **OWN/ENG** XSD validation of outgoing XML. Today only structural checks run; no XSD is vendored (D6).
      Evidence: `lib/nav/xsd-validate.test.ts` + pinned commit recorded in `lib/nav/xsd/README.md`.
- [ ] **TAX/NAV** VAT exemption codes (`fix/nav-vat-exemption-codes`): KBAET/KBAUK/EUFAD37/ATK mapping,
      legacy AHK refused, NAV validation #69 buyer rule (D3–D5).
      Evidence: `lib/nav/invoice-xml.vat-codes.test.ts`, `lib/invoices/vat.test.ts` + sign-off PR.
- [ ] **ENG** Gapless numbering under concurrency. Evidence: `lib/invoices/atomic-numbering.test.ts`,
      `docs/decisions/2026-09-22-atomic-invoice-numbering.md` (on main).
- [ ] **ENG** Storno / helyesbítő linkage and NAV `invoiceReference`. Evidence: `__tests__/api/invoices/storno-api.test.ts`,
      `storno-modify-api.test.ts`.
- [ ] **ENG** Authenticated create → preview → PDF E2E on the redesigned UI (queue: E2E specs still describe the old UI).
      Evidence: green Playwright run in CI.
- [ ] **ENG** Security/privacy review: credential encryption, API keys, admin endpoints, v1 rate limiting
      (queue: in-memory limiter). Evidence: `security-reviewer` report in `docs/audits/<date>/`.
- [ ] **ENG** Error tracking and cron-failure alerting (queue Phase 0, open). Evidence: alert test + runbook entry.
- [ ] **ENG/LAW** Self-serve data export and account deletion (queue Phase 0, open); retention per
      `docs/decisions/2026-09-22-invoice-retention-on-account-deletion.md`. Evidence: tests + LAW sign-off PR.
- [ ] **LAW** ÁSZF, privacy notice, processor inventory, backups/recovery wording; every placeholder replaced.
      Evidence: sign-off PR on the legal pages.
- [ ] **OWN** Billing/pricing, support policy, domain/auth cutover. Evidence: ADR in `docs/decisions/`.

### 1.2 Receipts (nyugta, eNyugta)

- [ ] **OWN/TAX** Receipt storno (`feat/receipt-storno`, PR #126, "needs sign-off"): cancelling receipt numbering and
      `modifyingDocument` in the NAV daily report. Evidence: `lib/receipts/storno.test.ts`,
      `lib/receipts/daily-report-storno.test.ts` + sign-off on PR #126.
- [ ] **NAV** Daily report verified in `test` mode. Evidence: `lib/nav-receipt/daily-report-run.test.ts` + run log.
- [ ] **OWN** Production receipt submission stays refused (`production_not_supported`): no verified NAV production
      eRECEIPT host exists. TODO(owner + NAV): confirm the host before this gate can even be opened.
      Evidence: `lib/nav-receipt/environment.test.ts`.

### 1.3 Végszámla / előleg (final invoice deducting advances)

- [ ] **TAX/OWN** `feat/final-invoice-advance-deduction` (PR #129, "needs sign-off"): the Áfa tv. assumptions listed
      in the PR and the NAV 3.0 `advanceData/advancePaymentData` usage (D1, D2).
      Evidence: sign-off on PR #129.
- [ ] **ENG** Double-deduction block and totals. Evidence: `lib/invoices/advance-deduction.test.ts`,
      `advance-guard.test.ts`, `final-invoice-handler.test.ts`, `__tests__/api/invoices/final-invoice-api.test.ts`.
- [ ] **NAV** A végszámla with advance lines accepted in the `test` environment and read back. Evidence: run log.

### 1.4 AI assistant

- [ ] **ENG** Stays behind `ASSISTANT_ENABLED` + allow-list until every item below is closed.
      Evidence: `lib/assistant/config.test.ts`.
- [ ] **ENG** No write without a confirm card; secrets never pass through chat.
      Evidence: `lib/assistant/confirm.test.ts`, `secret-guard.test.ts`, `__tests__/api/assistant-confirm.test.ts`.
- [ ] **ENG** `security-reviewer` pass on each slice-4 tool PR (look, logo, billing defaults, partner, e-mail template).
      Evidence: report per PR.
- [ ] **OWN** Slice-4 open questions Q1–Q8 in `docs/plans/2026-12-05-assistant-ux-and-slice4.md` (branch
      `docs/assistant-ux-slice4`), in particular Q3 (e-mail template through chat) and Q2 (bank account never through chat).
- [ ] **OWN/ENG** Login e-mail change and reminder settings through chat (D7, D8).
- [ ] **LAW** LLM provider in the processor inventory and the privacy notice. Evidence: sign-off PR.

### 1.5 Partner autosave + unified search

- [ ] **ENG** PR 1 autosave (`feat/partner-autosave`, not gated). Evidence: `lib/clients/auto-save.test.ts`,
      `lib/clients/dedupe.test.ts`; backfill script `scripts/backfill-client-dedupe-keys.mjs` run once by Ship.
- [ ] **ENG** PR 2 unified search without cross-account data: audit table, rate limit, `pickToken`.
      Evidence: spec tests 22–25, 27, 30–41, 44 + `security-reviewer` report.
- [ ] **LAW/OWN** PR 3 partner network (one account's data shown to another): never auto-merged.
      Needs D9 and D15. Evidence: sign-off PR; spec tests 16–21, 26, 28–29, 43.
- [ ] **OWN** Spec §11 questions 2–5 (EV signal from `taxMode`, EV address reveal limit, 90-day audit retention).
- [ ] **OWN/LAW** Company-data provider under contract before any bulk registry import (D14).

### 1.6 Bank import + matching (Phase 2, started early by owner override 2026-12-03)

- [ ] **ENG** CSV + camt.053 parsing. Evidence: `lib/bank-import/camt053.test.ts`, `csv/csv.test.ts`,
      `dedupe.test.ts`, `decimal.test.ts` (branch `feat/bank-matching`).
- [ ] **ENG** Auto-confirm gate: only exact, unambiguous matches confirm; the two scorer defects in spec §0 fixed.
      Evidence: `lib/bank-matching/score.test.ts` + the gate tests in spec §8.
- [ ] **ENG** Human review queue for every non-exact candidate (part of the gate, not a follow-up).
      Evidence: screen tests + `ux-reviewer` report.
- [ ] **ENG** Failure modes: malformed file, duplicate import, wrong account, FX row. Evidence: fixtures in `lib/bank-import/__fixtures__/`.
- [ ] **TAX/OWN** Spec §10 Q1 (waiving a shortfall marks an invoice paid) and Q4 (booking vs value date).
- [ ] **LAW** Retention of imported transactions stated in the privacy notice before any external user (spec §10 Q6).
- [ ] **OWN/LAW** Live bank connection: not started. Needs provider quotes (D13), a provider/security review and a
      legal answer on data handling. Evidence: ADR + review report.

### 1.7 Webshop W1 (InvoHub API) / W2 (WooCommerce plugin)

- [ ] **ENG** API-key scopes, default-deny. Evidence: spec §2.3 tests.
- [ ] **ENG** "Never auto-finalizes uncertain" property tests. Evidence: `lib/webshop/decide.test.ts`,
      `lib/webshop/order-to-invoice.test.ts` (spec §11).
- [ ] **OWN** `WEBSHOP_AUTO_FINALIZE_ENABLED` stays unset in production until signed off (D10). Unset = every order is a draft.
- [ ] **TAX** Prepaid, not yet shipped order: teljesítés date vs előlegszámla; 8-day `staleOrder` window (D11).
- [ ] **LAW/OWN** `orderSnapshot` retention (D12) and the checkout taxpayer lookup W1e (spec Q3): W1e stays unmerged until answered.
- [ ] **OWN** EU-consumer orders in the review list before the OSS item ships (D12).
- [ ] **OWN** Production API host and terms/privacy URLs for the plugin `readme.txt` (spec Q4).
- [ ] **ENG** Plugin security list in spec §13 and ZIP packaging. Evidence: spec §15 tests + `security-reviewer` report.

### 1.8 OSS + foreign-language invoices (de / fr / es)

Research only: `docs/research/2026-12-05-oss-vat-rates.md` and `2026-12-05-invoice-texts-de-fr-es.md` on branch
`docs/oss-and-languages-research`. No code is approved.

- [ ] **TAX** Every EU rate row is `TODO(needs-human-review)`: confirm on TEDB or the national authority, and re-check in
      the last week of December 2026 for 2027 changes. No rate goes into `lib/invoices/vat.ts` before that.
- [ ] **TAX** Can an AAM seller register for OSS, and what happens to AAM status? The UI must not offer OSS to AAM users until answered.
- [ ] **TAX/NAV** OSS goods in NAV XML (`vatOutOfScope` case, foreign VAT amount): test-environment round trip + sign-off. No auto-submit before.
- [ ] **LAW/TAX** Does a foreign-language expression satisfy Áfa tv. 169. § h), l), n), or must the Hungarian one appear?
      Until answered, legal mentions print bilingually (HU + document language).
- [ ] **LAW** de/fr/es legal wording, and the still-pending English wording (queue: LEGAL-GATED). Evidence: sign-off PR.
- [ ] **OWN** Owner's Számlázz.hu VAT list with sources (queue: BLOCKED, TAX-GATED).

### 1.9 Logo upload

- [ ] **ENG** Upload validation and SVG sanitising. Evidence: `lib/companies/logo-validation.test.ts`,
      `logo-service.test.ts`, `__tests__/api/company-logo-api.test.ts` (branch `feat/invoice-logo-upload`).
- [ ] **ENG** `@resvg/resvg-js` native addon loads on Vercel (see §3). Evidence: smoke-check log after deploy.
- [ ] **ENG** `security-reviewer` pass on the upload route (size limit, content sniffing, no external resources). Evidence: report.

### 1.10 Later phases (not started; listed so nobody claims them)

- [ ] **TAX** Phase 3 EV tax calculator: tax-professional validation of rule files and regression fixtures. No rule file exists yet.
- [ ] **LAW/ENG** Phase 4 M2M filing: threat model, load test, NAV failure/recovery, meghatalmazás flow, legal review of the "replaces the accountant" claim.

## 2. Blocking owner decisions (nyitott tulajdonosi döntések)

| # | Question | Blocks | Who answers | Source |
|---|----------|--------|-------------|--------|
| D1 | Are only **paid** advances deductible on a végszámla? | §1.3, PR #129 | OWN + TAX | PR #129 assumptions |
| D2 | **Helyesbítő of an advance** invoice: allowed, and how does it affect an existing deduction? | §1.3 | OWN + TAX | PR #129 assumptions |
| D3 | **Legacy AHK** invoices: how is a storno/helyesbítő of one handled and reported? Today NAV submission is refused. | §1.1 | TAX + NAV | `lib/invoices/vat.ts`, `service.ts` TODOs on `fix/nav-vat-exemption-codes` |
| D4 | **KBAET buyer rule**: official source for "OTHER buyer + community VAT number" (code cites NAV validation #69). | §1.1 | TAX + NAV | `lib/nav/invoice-xml.ts` on the same branch |
| D5 | **EUFAD37 wording** printed on the invoice (HU and EN). | §1.1, §1.8 | TAX + LAW | `lib/invoices/vat.ts` |
| D6 | **XSD files to vendor**: owner downloads from `github.com/nav-gov-hu/Online-Invoice`, checks licence, records the pinned commit; also approve an XSD validator dependency. Agents must not download them. | §1.1 | OWN | `lib/nav/xsd/README.md` on `feat/nav-readback-xsd-check` |
| D7 | **Better Auth `changeEmail`**: enable the verified e-mail change flow, and allow it from the assistant? | §1.4 | OWN + ENG | `lib/assistant/secure-update.ts` |
| D8 | **Notification-preferences store**: none exists; build one or keep reminder settings as the only switch? | §1.4 | OWN | `lib/assistant/tools/reminder-tool.ts` |
| D9 | **Notify existing companies** before they become searchable, and update the privacy policy first? | §1.5 PR 3 | OWN + LAW | partner spec §11 Q1 |
| D10 | **Webshop auto-finalize**: enable in production, and default new connections to on or drafts-only? | §1.7 | OWN | webshop spec Q1 |
| D11 | **Webshop prepaid teljesítés**: normal invoice dated at payment, or előlegszámla? Stale-order window? | §1.7 | TAX | webshop spec Q2 |
| D12 | **Webshop retention** of `orderSnapshot` (90 days proposed, unconfirmed) and **EU-consumer drafts**: issuable with the Hungarian rate after a confirmation, or blocked until OSS ships? | §1.7 | OWN + LAW + TAX | webshop spec Q5, Q6 |
| D13 | **Bank provider quotes**: request from Salt Edge and Enable Banking; pick and contract one. | §1.6 live connection | OWN | `docs/plans/2026-12-04-bank-integration.md` (branch `docs/bank-integration-plan`) |
| D14 | **Company-data provider**: quote and contract (candidates: Opten, Céginformáció.hu, CompanyWall, Bisnode/D&B). | §1.5 | OWN | `docs/plans/2026-12-04-webshop-plugins-and-company-import.md` |
| D15 | **Lawyer for ÁSZF / privacy notice** covering the partner network, bank data, webshop data and the LLM processor. | §1.1, §1.4–§1.7 | OWN, then LAW | roadmap Phase 1 gate |

TODO(owner): D1 and D2 are recorded here from the PR #129 hand-off; the exact assumption list lives in that PR, not in the repo.
Record each answer as an ADR in `docs/decisions/` and link it from the row.

## 3. Production ops

- [ ] **Additive-only `db:push`.** Only Ship runs it. New tables, nullable columns, defaulted columns and indexes only.
      Any DROP, rename or data-loss statement aborts the ship. Implementers run `drizzle-kit generate` and nothing else.
- [ ] **Migration renumbering.** `main` ends at `0015`. Six branches each carry their own `0016`:
      `feat/final-invoice-advance-deduction`, `feat/receipt-storno`, `feat/nav-readback-xsd-check`,
      `feat/partner-autosave`, `feat/bank-matching`, `feat/assistant-slice4` (which also carries `0017`).
      Merge one at a time; after each merge the next branch rebases, deletes its SQL + snapshot + journal entry and
      regenerates. Never hand-edit `drizzle/meta/_journal.json`. Evidence: `chore/db-migration-check` green on main.
- [ ] **One `vercel --prod` per session.** Agents commit locally; push, PR and merge happen in one batch at the end,
      then `db:push`, then a single deploy. Git auto-deploy stays off.
- [ ] **NAV production behind `NAV_PRODUCTION_ENABLED`.** Unset in every environment agents touch. Agents and CI use
      `demo`/`test` only. Evidence: `lib/nav/environment.test.ts`, `lib/nav/auto-submit.test.ts`.
      Turning it on is an owner action after §1.1 is closed.
- [ ] **Feature flags default off:** `ASSISTANT_ENABLED`, `WEBSHOP_AUTO_FINALIZE_ENABLED`. Check the Vercel env list before each deploy.
- [ ] **resvg smoke check on Vercel.** After the first deploy containing `feat/invoice-logo-upload`, generate one PDF
      with an SVG logo in production and confirm the function did not fail to load the native binary. TODO(ENG): add this
      to the Ship smoke test.
- [ ] **Secrets out of the repo.** No `.env`, SMTP, NAV, M2M or API-key values committed; none invented. The production
      `DATABASE_URL` lives only in the owner's main checkout. Tests mock `@/db`. Evidence: secret scan in CI.
- [ ] **Post-deploy smoke:** sign in, create a draft, preview, PDF. Production DB = drafts only for agent checks.
- [ ] **Backups and recovery** verified once by restore, not by assumption. Evidence: dated note in `docs/audits/`.

## 4. Marketing claims guard (mit szabad állítani)

Rule: `marketing/` and the in-app copy describe only what is shipped on `main`, deployed and gated. The owner spec of
2026-10-21 goes further: no future-feature marketing. Run the `claims-check` skill before any copy change ships.

**May be claimed now** (present tense, once the matching §1 items are closed):

- Creating, sending and exporting invoices, díjbekérő and előlegszámla in Hungarian and English.
- Storno and helyesbítő documents; continuous numbering.
- NAV Online Számla submission: only after the §1.1 NAV item is closed. Until then say what the app does, not "NAV-compliant".

**May not be claimed:**

- "Replaces your accountant" / "kiváltja a könyvelőt", in any wording, anywhere. Needs the Phase 4 legal review.
- Tax calculation, tax advice, or any tax figure. Phase 3 has not started.
- Tax-return filing or NAV M2M submission.
- Bank connection, automatic payment matching, "always know who paid" before §1.6 is closed.
- Webshop/WooCommerce integration, AI assistant, OSS, German/French/Spanish invoices, partner network: not on `main`.
- "Compliant", "certified", "NAV-approved", "GDPR-compliant" as bare claims. TODO(LAW): approve any compliance wording.

"Hamarosan" / "coming soon" is the most a gated feature may get, and under the 2026-10-21 owner spec even that stays
off the landing page unless the owner asks for it.

- [ ] **ENG** `i18n-claims-checker` report on `marketing/` and both locales. Evidence: `docs/audits/<date>/REPORT.md`.
- [ ] **LAW** Sign-off PR on compliance-related copy.
