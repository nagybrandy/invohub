# 2026-12-10 — Real incoming invoices from NAV (queryInvoiceDigest INBOUND)

Supersedes the "data source" part of
`2026-09-21-no-incoming-invoice-screen-yet.md`.

## Decision

- `POST /api/nav/incoming` syncs supplier invoices with NAV Online Számla 3.0
  `queryInvoiceDigest`, `invoiceDirection: INBOUND`, by issue date, page by
  page, in windows of at most 35 days (default range: last 35 days, max 365).
- Only with the company's **own** NAV technical user. The shared InvoHub NAV
  test account belongs to another taxpayer, so its inbound invoices must never
  land in a customer's account.
- Demo mode returns nothing and the sync refuses (`navDemoMode`): demo never
  shows invented supplier invoices.
- Production follows the existing server gate (`NAV_PRODUCTION_ENABLED`,
  `resolveNavCredentials`). Agents and CI only ever use the test environment
  or mocks. Production use needs human sign-off (CLAUDE.md, `lib/nav/`).
- Rows are keyed `<supplier tax number>/<invoice number>`; gross = net + VAT
  in the invoice currency; due date = NAV `paymentDate`; the digest is kept in
  `raw_payload` (`source: "nav"`). Item-level data (`queryInvoiceData`
  INBOUND) is a later step for cost accounting (Phase 3).
- The legacy fixed demo stub (`GET ?sync=true`) stays dev/seed-only.

## Open

- Not verified against the live NAV test environment from this repo (no
  credentials in CI). First manual run with a real test technical user should
  confirm paging and the 35-day window limit.
- Screen and navigation entry: separate change.
