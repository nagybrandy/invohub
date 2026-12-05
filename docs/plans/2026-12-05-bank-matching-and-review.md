# Bank matching and review queue — Phase 2, slices 2–3 (2026-12-05)

Builds on `docs/plans/2026-12-04-bank-integration.md` (branch `docs/bank-integration-plan`)
and the parser/schema slice on `feat/bank-statement-parsers` (slice 1).
Design: Claude Design canvas `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row
"Banki kivonat — import, párosítás és ellenőrzési sor" (boards `Bank*.dc.html`).

**Hard rule (CLAUDE.md, owner 2026-12-03):** only an exact, unambiguous match may
auto-confirm. Everything else waits for a human. Partial payments, overpayments,
FX and multi-invoice transfers are never automatic.

## 0. What exists today

| Thing | Where | Note |
|---|---|---|
| Pure scorer | `lib/bank-matching/{score,normalize,types}.ts` | `findMatchCandidates`, `reviewQueue`, per-pair `autoFinalize` |
| Parsers, dedupe | `lib/bank-import/*` (slice 1, uncommitted) | amounts are signed decimal **strings**, any ISO currency |
| Tables | `bank_statement_import`, `bank_transaction`, `bank_match` (slice 1) | `bank_match.decision`: `pending｜confirmed｜rejected｜auto` |
| Payment | `markInvoicePaid(userId, id, {paymentMethod?, paidAt?, paidAmount?})` in `lib/invoices/service.ts:779` | `paidAmount` is *this* payment; it accumulates onto `invoice.paidAmount`; status derived by `deriveInvoiceStatusFromPayment` |
| Route | `app/api/invoices/[id]/mark-paid+api.ts` | `requireSession` + `parseMarkPaidInput` |
| Dashboard | `components/dashboard/NextActionsCard.tsx` (`home.nextSteps.*`) | max three cards, only data-backed |

### Two defects in the existing scorer that slice 2 must fix first

1. **`confidenceFromScore` returns `exact` for amount + exact name + date window with no
   invoice number in the remittance.** That path sets `autoFinalize: true` and breaks the hard
   rule. Change it to `high`. `exact` then means only `invoice_number_in_remittance` +
   `amount_equal`.
2. **Invoice-number containment is a raw substring test** (`remittance.includes(invoiceRef)`),
   so `INV-2026-0014` matches a remittance holding `INV-2026-00147`. Require that the
   characters before and after the hit are not alphanumeric (compare on the compacted
   string with a boundary check on digits: the hit must not be preceded or followed by a digit).

Also note `autoFinalize` is decided per pair. It knows nothing about other invoices or
other transactions, so it is **not** the auto-confirm decision. See §1.2.

## 1. Matching rules

### 1.1 Inputs

- **Transactions:** credits only (`amount > 0`). Debits are stored (dedupe needs them) with
  status `ignored`, `ignoreReason = "debit"`, no candidates. This covers refunds we sent,
  bank fees, tax payments.
- **Open invoices (`MatchableInvoice`):** same `userId`; `documentType` in `invoice | advance`;
  `status` in `sent | unpaid | overdue | partially_paid`; outstanding = total − `paidAmount` > 0.
  Never: `draft`, `proforma` (status or document type), `cancelled`, `paid`, `storno`, `modify`
  documents, or an invoice that has an active storno.
- Adapter `toMatcherTransaction` / `toMatchableInvoice` in `lib/bank/adapters.ts`: decimal
  string → integer minor units for comparisons. Extend `MatchableInvoice` with
  `outstandingAmount`; score against outstanding, not total. Widen `currency` to `string`.

### 1.2 Auto-confirm gate (new pure function)

`decideAutoConfirm(tx, candidatesForTx, openInvoices, batchContext): { invoiceId } | null`
in `lib/bank-matching/auto-confirm.ts`. Returns an invoice only if **all** hold:

1. `tx.amount > 0` and `tx.currency === invoice.currency`.
2. `tx.amount === invoice.outstandingAmount` in minor units (no epsilon), and
   `invoice.paidAmount === 0` (a remaining balance after a partial payment is never auto).
3. The invoice number is in the remittance (boundary-safe, §0).
4. Exactly one open invoice number of this user appears in the remittance.
5. No other transaction in the same run or already stored (not `ignored`, not undone)
   qualifies for the same invoice. If two do, **both** go to review.
6. The transaction has no existing `confirmed`/`auto` match, and the pair was never
   `rejected` or `undone` by a human (a human "no" is permanent for auto).

Anything else → `null` → review. An equal-amount open invoice whose number is *not* in the
remittance does not block (the reference disambiguates), but is listed as a second candidate
on the transaction detail.

### 1.3 Edge cases

| Case | Detection | Result |
|---|---|---|
| One transfer, several invoices | ≥2 open invoice numbers in remittance; or no single candidate and a subset of the payer's open invoices (same normalized name, ≤4 invoices) sums exactly to the amount | Review. Group suggestion with pre-filled allocations (`BankFlows` "Egy utalás, több számla"). One click confirms all; never auto |
| Several transfers, one invoice | amount < outstanding, invoice number in remittance or name matches | Review, "Részfizetés…" pre-filled with the transfer amount. Each transfer is its own match row. The last one that clears the balance is also review (rule 1.2.2) |
| Bank fee deducted | `amount_near` and amount < outstanding (existing window: 50 Ft / 0.50 €) | Review. Two explicit choices: partial payment (default) or "kifizetve, a különbözetet elengedem" (`settledShortfall` stored on the match). Never auto |
| Overpayment | amount > outstanding | Review. Apply outstanding to the invoice; remainder stays on the transaction as `unallocatedAmount` ("Túlfizetés" chip) or is allocated to another invoice. No document is issued, nothing is credited automatically |
| FX: transfer currency ≠ invoice currency | scorer returns `null` today. New cross-currency candidate only when the invoice number is in the remittance (reason `currency_differs`) | Review only. User types the amount in the invoice currency; we store both amounts. No rate is computed or suggested in v1 |
| Reference typo | number not found; Levenshtein ≤1 on the numeric tail, or tail-only hit (`0144`) | New reason `invoice_number_similar` (+20). Capped at `high`; never `exact`, never auto |
| Same amount, two open invoices | ≥2 candidates with `amount_equal` and no number in remittance | Review, ranked; UI states why ("két nyitott számlád is …") |
| Storno / cancelled invoice | excluded from candidates | If its number is in the remittance: transaction is `unmatched` with hint `referencesCancelled`. If an invoice is cancelled *after* confirmation: match stays, detail shows a warning, no automatic change |
| Proforma (díjbekérő) | excluded from candidates | If its number is in the remittance: hint `referencesProforma` with a link to the proforma and "Számla kiállítása". If already converted (`convertedFromInvoiceId`), the converted invoice becomes a `high` candidate (review). A proforma is never marked paid |
| Refund / outgoing debit | `amount <= 0` | `ignored` (`debit`), no candidates |
| Duplicate upload | slice 1 dedupe | No new rows, existing decisions untouched |
| Unsupported currency or no candidates | — | `unmatched`; manual "Számla keresése" |

Ranking: score desc, then `invoice_number_in_remittance` first, then earlier due date, then
invoice id. Show at most 5 candidates; "Másik számla keresése" covers the rest.

## 2. State machine

**Transaction `status`** (new column):

```
            import
              │
   amount<=0 ─┼──────────────► ignored(debit)
              │ gate passes
              ├──────────────► auto_confirmed ──undo──► needs_review
              │ ≥1 candidate
              ├──────────────► needs_review ──confirm(Σ allocations)──► confirmed
              │ 0 candidates                 └─ignore──► ignored(user) ──restore──► needs_review｜unmatched
              └──────────────► unmatched ──manual pick──► confirmed
   confirmed ──undo all matches──► needs_review
```

`confirmed`/`auto_confirmed` may carry `unallocatedAmount > 0` (overpayment).

**Match `decision`:** `pending → confirmed | rejected`; `auto → undone`; `confirmed → undone`;
`undone → confirmed` (human only); `rejected → confirmed` (human, via manual search only).
`auto` is written only by the gate. `rejected`/`undone` pairs are never re-proposed as the top
candidate and never auto-confirmed.

Invariants (assert in service, test as properties):
- Σ `appliedAmount` of active (`confirmed`,`auto`) matches of a transaction ≤ transaction amount
  (same-currency case).
- A transaction with an active match is never `needs_review`/`unmatched`/`ignored`.
- Every active match has exactly one corresponding payment applied to its invoice; every
  undone match has it reversed.

## 3. Wiring to invoices

New service `lib/bank/reconcile.ts` (server only). No route calls `markInvoicePaid` directly.

**Confirm** (`confirmAllocations(userId, transactionId, allocations, actor)`):
1. Load transaction and invoices scoped by `userId`; re-validate each invoice is still open.
2. Guarded write: `UPDATE bank_match SET decision=… WHERE id=? AND decision IN ('pending','undone','rejected')`
   (or insert for a manual pick). Zero rows → `409`. This is the idempotency guard.
3. Snapshot on the match: `prevInvoiceStatus`, `prevPaidAmount`, `prevPaidAt`, `prevPaymentMethod`.
4. `markInvoicePaid(userId, invoiceId, { paidAmount: appliedAmount, paidAt: tx.bookingDate })`.
   Do not pass `paymentMethod` (keep the invoice's own). For "elengedem" pass the full
   outstanding and store `settledShortfall`.
5. Update transaction `status` / `unallocatedAmount`; append `bank_match_event`.
6. If step 4 throws, revert step 2 and report `500`. Use `db.transaction` if the driver in
   `db/index.ts` supports it; otherwise this compensate order.

**Undo** (`undoMatch(userId, matchId, actor)`): new
`reverseInvoicePayment(userId, invoiceId, { amount, restore })` in `lib/invoices/service.ts`:
`paidAmount = max(0, paidAmount − amount)`; if the result equals `prevPaidAmount`, restore
`prevInvoiceStatus`, `prevPaidAt`, `prevPaymentMethod` exactly (so `sent` comes back as `sent`);
otherwise re-derive status with `deriveInvoiceStatusFromPayment` and keep `paidAt`. Refuse
(`409 invoice_changed`) if the invoice is now `cancelled` or its `paidAmount` < the amount to
reverse. Then `decision = undone`, transaction → `needs_review`, event appended. Undo is
available for `auto` and `confirmed`, with no time limit.

`markInvoicePaid` itself is unchanged.

## 4. Schema additions (additive only, one generated migration)

`bank_transaction`: `status text not null default 'unmatched'`, `ignore_reason text`,
`ignored_at timestamp`, `ignored_by_user_id text`, `unallocated_amount numeric(14,2)`,
`hint text` (`referencesProforma｜referencesCancelled`), index `(user_id, status)`.

`bank_match`: `applied_amount numeric(14,2)`, `applied_currency text`, `kind text`
(`full｜partial｜overpayment｜split｜fx｜shortfall`), `reasons text` (JSON array),
`settled_shortfall numeric(14,2)`, `matcher_version text`, `prev_invoice_status text`,
`prev_paid_amount numeric(14,2)`, `prev_paid_at timestamp`, `prev_payment_method text`,
`undone_at timestamp`, `undone_by_user_id text`. `decision` gains the value `undone`.

New `bank_match_event` (append-only audit): `id`, `user_id`, `transaction_id`, `match_id` (nullable),
`invoice_id` (nullable), `action` (`imported｜auto_confirmed｜confirmed｜rejected｜ignored｜restored｜undone`),
`actor` (`system｜user`), `actor_user_id` (nullable), `detail text` (JSON: amounts, reasons, gate
inputs), `created_at`. Never updated or deleted by app code.

**Audit fields, summary:** who (`decidedByUserId` / `actor_user_id`, null = system), when
(`decidedAt`, `undone_at`, event `created_at`), what (`decision`, `kind`, `applied_amount`), why
(`reasons`, `score`, `confidence`, `matcher_version`), and the invoice state before the change.

## 5. API routes

All under `app/api/bank/`, every handler starts with `requireSession(request)` →
`unauthorizedResponse()`. Every query filters by `session.user.id`; ids from the URL are
looked up with `AND user_id = ?` and return `404` on miss (never `403`, no existence leak).
Bodies are parsed by pure validators in `lib/bank/input.ts` (unit-tested). Amounts travel as
decimal strings. No bank route is exposed under `/api/v1` in these slices.

| Route | Body / query | Response |
|---|---|---|
| `POST /api/bank/imports` | multipart `file` (≤5 MB) | `{ import, counts: { total, new, duplicate, skipped, autoConfirmed, needsReview, unmatched, ignored }, skippedRows }`; errors `400 { error: "unknown_format｜unreadable_file｜too_large", detail }` and nothing stored |
| `GET /api/bank/imports` | — | `{ imports: [...] }` |
| `GET /api/bank/transactions` | `status?`, `importId?`, `cursor?`, `limit≤50` | `{ transactions, nextCursor, counts }` |
| `GET /api/bank/transactions/[id]` | — | `{ transaction, candidates: [{ matchId, invoice: { id, number, clientName, total, outstanding, dueDate, currency }, score, confidence, reasons, decision }], whyReview, events }` |
| `POST /api/bank/transactions/[id]/confirm` | `{ allocations: [{ invoiceId, amount }], shortfall?: "partial"｜"settle" }` | `{ transaction, invoices }`; `409` if already decided, `422` if Σ > amount or invoice not open |
| `POST /api/bank/transactions/[id]/reject` | `{ invoiceId }` | `{ transaction }` |
| `POST /api/bank/transactions/[id]/ignore` · `/restore` | `{}` | `{ transaction }` |
| `POST /api/bank/matches/[id]/undo` | `{}` | `{ transaction, invoice }` |
| `GET /api/bank/summary` | — | `{ needsReview: number, latestImportAt }` |

If slice 1 already ships the upload route, slice 2 extends it to run matching after insert.
Uploaded file bytes are parsed in memory and not persisted.

## 6. UI

Route `app/(app)/invoices/bank/index.tsx` (import + list), `…/bank/review.tsx` (queue),
`…/bank/[id].tsx` (detail). Helpers in `lib/navigation.ts`: `bankStatement`,
`bankReview`, `bankTransaction(id)`; entry under Számlák in `lib/app-navigation.ts`.

| Component (new, `components/bank/`) | Board | Built from |
|---|---|---|
| `StatementUploadCard` | BankImport, BankImportStates | `Card`, `Button`, `StateView`; web file input in a `.web.tsx` with `webDomProps` |
| `ImportSummaryCard` | BankImport | `Card`, `Badge` |
| `BankStatusChip` | all | `Badge` + lucide icon; status never by colour alone |
| `TransactionList` | BankTransactions(+Mobile) | `ListScreen`, `DataTable` ≥768 px, cards below; `SegmentedControl`/`ChoicePill` filter; early-return `EmptyState` (no `ListEmptyComponent` element) |
| `ReviewQueueItem`, `CandidateRow`, `MatchReasonChips` | BankReview(+Mobile) | `Card`, `Button`, `Tooltip` |
| `PartialPaymentSheet`, `OverpaymentSheet`, `SplitAllocationSheet`, `ShortfallSheet`, `FxAmountSheet` | BankFlows, BankPartialMobile | `Sheet` on mobile, `confirm-dialog`-style modal on desktop, `FormControl` + `Input` |
| `UndoMatchDialog`, `TransactionHistory` | BankFlows, BankUndoMobile | `ConfirmDialog`, `Toast` |
| `NextActionsCard` bank card (edit) | BankDashboardCard(+Mobile) | existing card pattern; shown only when `needsReview > 0`; priority after NAV errors, before overdue |

Hooks in `hooks/`: `useBankImports`, `useBankTransactions(status)`, `useBankTransaction(id)`,
`useBankSummary`, mutations `useConfirmMatch`, `useRejectMatch`, `useIgnoreTransaction`,
`useUndoMatch` — all through `apiFetch`.

**Accessibility:** real buttons, 44 px targets; chips carry text + icon; reason chips
read as "Összeg egyezik" / "Számlaszám nincs a közleményben" (not ✓/✗ alone); filter is a
`tablist`; dialogs trap focus, `Esc` closes, focus returns to the trigger; undo confirm is
an `alertdialog`; after a decision, focus moves to the next queue item's heading and a polite
live region announces "Párosítva: INV-…, következő tétel 2 / 9"; amount inputs have visible
labels and `inputMode="decimal"`; keyboard shortcuts on web only (↑ ↓, Enter, N, R, I), off
while an input is focused; contrast ≥4.5:1 (chip colours on the boards already pass).
No `style` arrays; `className` only.

## 7. i18n (add to both `hu.ts` and `en.ts`)

| Key | hu | en |
|---|---|---|
| `bank.title` | Banki kivonat | Bank statement |
| `bank.subtitle` | Töltsd fel a netbankból letöltött kivonatot, és megmutatjuk, melyik számládra érkezett befizetés. | Upload the statement you downloaded from your bank and we show which invoices were paid. |
| `bank.upload.title` | Új kivonat feltöltése | Upload a statement |
| `bank.upload.drop` | Húzd ide a kivonatfájlt, vagy válaszd ki | Drop the statement file here, or choose it |
| `bank.upload.formats` | camt.053 (XML) vagy CSV, legfeljebb 5 MB | camt.053 (XML) or CSV, up to 5 MB |
| `bank.upload.choose` | Fájl kiválasztása | Choose file |
| `bank.upload.privacy` | Csak a feltöltött fájlt olvassuk be. Banki jelszót vagy netbanki hozzáférést nem kérünk. | We only read the file you upload. We never ask for your bank password or online banking access. |
| `bank.upload.parsing` | Beolvassuk a kivonatot… | Reading the statement… |
| `bank.summary.title` | Kivonat beolvasva | Statement imported |
| `bank.summary.counts` | {{total}} tétel volt a fájlban: {{new}} új, {{duplicate}} már szerepelt, ezeket kihagytuk. | The file had {{total}} items: {{new}} new, {{duplicate}} already imported and skipped. |
| `bank.summary.reviewCta` | {{count}} befizetés párosítása | Match {{count}} payments |
| `bank.error.unknownFormat.title` / `.body` | Ezt a fájlt nem ismerjük fel / A(z) {{file}} nem camt.053 (XML) és nem általunk ismert CSV. A netbankban válaszd az XML vagy a CSV exportot. Semmit nem mentettünk el. | We don't recognise this file / {{file}} is not camt.053 (XML) or a CSV we know. Choose the XML or CSV export in your bank. Nothing was saved. |
| `bank.error.unreadable.title` / `.body` | A fájlt nem tudtuk beolvasni / Töltsd le újra a netbankból, és próbáld meg ismét. Semmit nem mentettünk el. | We couldn't read the file / Download it again from your bank and retry. Nothing was saved. |
| `bank.error.tooLarge.title` / `.body` | A fájl túl nagy / A határ 5 MB. Tölts le rövidebb időszakot. | The file is too large / The limit is 5 MB. Export a shorter period. |
| `bank.error.allDuplicate.title` / `.body` | Ezt a kivonatot már feltöltötted / Mind a(z) {{count}} tétel szerepel már, újat nem vettünk fel. | You already uploaded this statement / All {{count}} items are already here; nothing new was added. |
| `bank.error.partial.title` | {{ok}} tétel beolvasva, {{skipped}} sort kihagytunk | {{ok}} items imported, {{skipped}} rows skipped |
| `bank.status.autoConfirmed` | Automatikusan párosítva | Matched automatically |
| `bank.status.confirmed` | Párosítva | Matched |
| `bank.status.needsReview` | Párosításra vár | Needs matching |
| `bank.status.unmatched` | Nincs találat | No match found |
| `bank.status.ignored` | Figyelmen kívül | Ignored |
| `bank.status.overpaid` | Túlfizetés | Overpayment |
| `bank.filter.all` | Mind | All |
| `bank.review.title` | Befizetések párosítása | Match payments |
| `bank.review.subtitle` | Mi csak javaslunk. A számla akkor lesz fizetett, ha rábólintasz. | We only suggest. An invoice is marked paid when you confirm. |
| `bank.review.candidates` | Lehetséges számlák | Possible invoices |
| `bank.review.confirm` | Ez az | This one |
| `bank.review.reject` | Nem ez | Not this |
| `bank.review.partial` | Részfizetés… | Partial payment… |
| `bank.review.ignore` | Figyelmen kívül | Ignore |
| `bank.review.search` | Másik számla keresése | Find another invoice |
| `bank.review.skip` | Kihagyom, következő | Skip, next |
| `bank.review.position` | {{index}} / {{total}} | {{index}} / {{total}} |
| `bank.review.why.sameAmount` | Azért kérdezünk, mert a közleményben nincs számlaszám, és {{count}} nyitott számlád is {{amount}}. | We're asking because the reference has no invoice number and {{count}} open invoices are {{amount}}. |
| `bank.review.why.less` / `.more` / `.fx` / `.multi` / `.typo` | {{diff}}-tal kevesebb érkezett / {{diff}}-tal több érkezett / Az utalás devizája eltér a számláétól / A közleményben több számlaszám szerepel / A közleményben a számlaszám nem pontos | {{diff}} less arrived / {{diff}} more arrived / The transfer currency differs from the invoice / The reference lists several invoices / The invoice number in the reference is not exact |
| `bank.strength.high` / `.medium` / `.low` | Erős egyezés / Közepes egyezés / Gyenge egyezés | Strong match / Medium match / Weak match |
| `bank.reason.amountEqual` / `.amountNear` | Összeg egyezik / Összeg közel van | Amount matches / Amount is close |
| `bank.reason.invoiceNumber` / `.invoiceNumberMissing` / `.invoiceNumberSimilar` | Számlaszám a közleményben / Számlaszám nincs a közleményben / Hasonló számlaszám a közleményben | Invoice number in reference / No invoice number in reference / Similar invoice number in reference |
| `bank.reason.nameExact` / `.nameSimilar` | Partner neve egyezik / Partner neve hasonló | Partner name matches / Partner name is similar |
| `bank.reason.dateInWindow` / `.onlyOne` / `.currencyDiffers` | Dátum a határidő közelében / Csak erre a számlára illik / Deviza eltér | Date near the due date / Fits only this invoice / Currency differs |
| `bank.partial.title` / `.amount` / `.remaining` / `.submit` | Részfizetés rögzítése / Erre a számlára jóváírt összeg / Hátralék marad / Részfizetés rögzítése | Record partial payment / Amount applied to this invoice / Remaining balance / Record partial payment |
| `bank.over.title` / `.keep` / `.split` / `.note` | {{diff}}-tal több érkezett / A számla kifizetve, a többlet túlfizetésként marad a tételen / A többletet másik számlára osztom / A túlfizetést nem írjuk jóvá automatikusan semmire, és nem készül róla bizonylat. | {{diff}} more arrived / Invoice paid, the extra stays on the item as overpayment / Apply the extra to another invoice / We never apply an overpayment automatically and no document is issued for it. |
| `bank.shortfall.partial` / `.settle` | Részfizetés: {{amount}}, {{diff}} hátralék marad / A számla kifizetve, a(z) {{diff}}-ot elengedem | Partial payment: {{amount}}, {{diff}} remains / Invoice paid, I waive {{diff}} |
| `bank.split.title` / `.allocated` | Utalás elosztása több számlára / Kiosztva | Split transfer across invoices / Allocated |
| `bank.fx.title` / `.amount` / `.note` | Az utalás devizája eltér a számláétól / A számlára jóváírt összeg ({{currency}}) / Eltérő devizánál soha nem párosítunk automatikusan. | Transfer and invoice currencies differ / Amount applied to the invoice ({{currency}}) / We never match automatically across currencies. |
| `bank.undo.action` / `.title` / `.body` / `.confirm` / `.done` / `.redo` | Párosítás visszavonása / Visszavonod a párosítást? / A(z) {{invoice}} számla újra {{status}} lesz, a befizetés visszakerül a párosításra várók közé. / Visszavonom / Párosítás visszavonva. / Mégis párosítom | Undo match / Undo this match? / Invoice {{invoice}} goes back to {{status}} and the payment returns to the matching queue. / Undo / Match undone. / Match again |
| `bank.hint.proforma` / `.cancelled` | A közlemény díjbekérőre hivatkozik. Állíts ki róla számlát, és azt párosítsd. / A közleményben szereplő számlát sztornóztad. | The reference points to a pro forma. Issue the invoice and match that. / The invoice in the reference was cancelled. |
| `bank.empty.first.title` / `.queue.title` / `.filter.title` | Még nem töltöttél fel kivonatot / Minden befizetés párosítva / Nincs ilyen állapotú tétel | No statement uploaded yet / All payments are matched / No items with this status |
| `bank.history.title` | Tétel története | Item history |
| `home.nextSteps.bank.label` / `.title_one` / `.title_other` / `.open` | Banki kivonat / 1 befizetés vár párosításra / {{count}} befizetés vár párosításra / Párosítás | Bank statement / 1 payment needs matching / {{count}} payments need matching / Match |

Run the `i18n-sync` skill after adding. No marketing copy changes in these slices.

## 8. Tests (write first)

**`lib/bank-matching/score.test.ts` (extend)**
- amount + exact name + date, no reference → `high`, `autoFinalize === false`.
- `INV-2026-0014` is not found inside `INV-2026-00147`; found with spaces, slashes, lower case.
- typo (`0147` → `0174`, tail only) → `invoice_number_similar`, never `exact`.

**`lib/bank-matching/auto-confirm.test.ts` (new) — "never auto-confirms ambiguous"**
Example tests, one per gate rule in §1.2, each returning `null`: amount off by 1 minor unit;
currency differs; invoice has prior partial payment; no number in remittance; two open numbers
in remittance; two transactions for one invoice (both null); previously rejected or undone pair;
negative amount; proforma/cancelled/storno/draft/paid invoice.

Property tests (`fast-check` if already a dev dependency; otherwise a seeded generator loop
of ≥500 cases in plain Jest):
1. For any generated (transactions, invoices): if `decideAutoConfirm` returns an invoice then
   exact minor-unit amount equality, same currency, boundary-safe number containment,
   `paidAmount === 0`, and it is the only open invoice whose number is in the remittance.
2. Taking any auto-confirmable pair and adding a second open invoice whose number is also in
   the remittance → `null`.
3. Adding a second transaction that also qualifies for the same invoice → `null` for both.
4. Mutating the amount by any non-zero delta → `null`.
5. No invoice id is ever returned for more than one transaction in a run.
6. Order independence: shuffling inputs does not change the set of auto-confirmed pairs.
7. Excluded invoice kinds never appear in any candidate list.

**`lib/bank/reconcile.test.ts` (mock `@/db`, mock `markInvoicePaid`)**
- import run: debits → `ignored(debit)`; auto → `markInvoicePaid` called once with
  `paidAmount` = amount and `paidAt` = booking date; review items → not called.
- confirm full / partial / overpayment (`unallocatedAmount`) / split (two calls) / shortfall
  settle / FX; Σ allocations > amount → 422; second confirm → 409 and no second
  `markInvoicePaid` call.
- undo restores `sent` exactly; undo after a later manual payment re-derives status; undo on
  a cancelled invoice → 409; undone pair is not auto-confirmed on re-run.
- every action appends exactly one `bank_match_event`.
- another user's ids → not found, no writes.

**`lib/invoices/service` — `reverseInvoicePayment`** unit tests (restore vs re-derive, floor at 0).

**API** (`app/api/bank/*` with mocked session): 401 without session; 404 cross-user; validator
tests in `lib/bank/input.test.ts`; upload errors store nothing.

**PR 2:** hook tests (mock `apiFetch`); component tests for `BankStatusChip`,
`CandidateRow` (reasons rendered as text), `ReviewQueueItem` (Ez az / Nem ez call the right
mutation, buttons disabled while pending), sheets (amount validation, remaining balance),
`UndoMatchDialog`, `NextActionsCard` (bank card hidden at 0, plural title); `lib/navigation.test.ts`
and `lib/app-navigation.test.ts` for the new routes; one Playwright spec with mocked API:
upload → summary → review → confirm → undo, at 390 and 1440.

## 9. Build split

**PR 1 — `feat/bank-matching-service` (backend, no UI).** Scorer fixes (§0), `auto-confirm.ts`,
adapters, schema additions + generated migration, `lib/bank/reconcile.ts`,
`reverseInvoicePayment`, API routes, all §8 non-UI tests. Depends on slice 1 being merged.
Ship gate: additive `db:push` only.

**PR 2 — `feat/bank-review-ui`.** Routes, components, hooks, i18n, navigation, dashboard card,
component + e2e tests. Follows the `Bank*` boards; Dóri's layout wins on conflict.

Neither touches `lib/tax`, `lib/nav`, `lib/m2m` or marketing, so neither is legal-gated; both
still need green typecheck + unit tests and the usual review.

## 10. Open questions for the owner

1. **Waiving a shortfall** ("kifizetve, a különbözetet elengedem") marks an invoice paid with
   less money received. OK for v1 within the 50 Ft / 0.50 € window, or partial-only until an
   accountant confirms how the difference should be treated?
2. **Equal-amount sibling invoice** without a reference does not block auto-confirm when the
   other invoice's number is in the remittance (§1.2). Stricter option: block. Default kept: allow.
3. **Auto-confirm on name-only evidence** is removed (§0.1). Confirm that is intended.
4. **Paid date:** booking date is used. Value date instead?
5. **FX:** v1 stores both amounts and asks the user for the invoice-currency amount. Should an
   MNB rate from `exchange_rate` be suggested later?
6. **Retention** of imported transactions (personal financial data): none set; needs a line in
   the privacy notice before external users.
