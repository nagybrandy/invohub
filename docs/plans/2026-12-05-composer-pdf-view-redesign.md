# Spec — invoice composer: PDF view, view switch, dense table view

Slug: `composer-pdf-view-redesign`
Date: 2026-12-05
Phase: 1 — Core invoicing (UI only; no tax, numbering or NAV behaviour changes)
Status: design + spec. No app code in this change.

Owner request (2026-12-05): invoice creation is hard to follow. Show the
invoice itself and let the user click the parts to edit them; mark what is
still missing with a red exclamation mark and a box; allow switching between
that and the table editor, with a default in Settings; redesign the table
editor because it is too big and has too much empty space.

## 1. Designs

Canvas: Claude Design artifact `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, row
"Számlaszerkesztő — PDF nézet, nézetváltó és tömör táblázatos nézet"
(y = 22020). Dóri's 2026-11 redesign is the baseline for app chrome; the paper
is Dóri's invoice paper (`docs/design/invoice-paper-2026-11/`).

| Artboard (`project/*.dc.html`) | Shows |
|---|---|
| `ComposerPdfView` | Desktop PDF view: header with the view switch, the paper at 130%, the "Kiállításhoz még kell" rail, sticky action bar |
| `ComposerPdfEditPopover` | The seven region states and the six edit surfaces (buyer, dates, line item, payment + currency, notes inline, seller read-only) |
| `ComposerPdfViewMobile` | 375 px: fit-width paper with tappable regions (A) and the bottom sheet after a tap (B) |
| `ComposerTableView` | Desktop table view: 12-column header grid, compact line table, optional preview side panel |
| `ComposerTableViewMobile` | 375 px table view: buyer card, 2-column date grid, collapsible line rows |
| `ComposerStates` | Empty new invoice, partially filled, validation error on Kiállítás, AAM user, EUR invoice |
| `SettingsComposerDefault` | Settings → Számlázási beállítások → "Alapértelmezett számlaszerkesztő nézet" (desktop + 375 px) |

The boards were not rendered or screenshot-checked (canvas rule: no
verification unless asked). Sizes were estimated; expect small layout
corrections when someone first opens them.

## 2. Interaction model

### 2.1 Two views, one engine

`useInvoiceComposer` stays the only state, validation and save engine. Both
views are presentations of the same `InvoiceComposerState`; switching views
never resets, saves or validates anything. `InvoiceComposer.tsx` picks the
body:

- `pdf` (new default): `ComposerPdfView`.
- `table`: today's sections (`StepPartner`, `StepDatesPayment`,
  `StepLineItems`, `DispatchCard`, `MoreSettingsCard`), restyled dense.

The switch is a two-option segmented control ("PDF nézet" / "Táblázat") in
the composer action bar, right of the save status; icon-only below the phone
breakpoint with the text as `accessibilityLabel`. It is hidden on the
read-only finalized-invoice screen and on the receipt composer (out of scope).

### 2.2 PDF view

The body is the invoice as a paper: an in-app component, `InvoicePaper`, that
lays out the strings of `buildDocumentContent()` with the tokens of
`lib/invoices/paper/tokens.ts`, using the user's own template (layout, font
pairing, logo, brand colour). It is **not** the pdfkit PDF; see open question
1. "Pontos PDF megnyitása" opens the real draft PDF (`InvoicePdfPreview`,
source `draft`) in the existing sheet.

Every region of the paper is a button. Activating it (click, tap, Enter,
Space) opens that region's editor:

- Desktop (window wider than `LAYOUT.phoneMax`, 700 px): a popover anchored under the region,
  320–480 px wide. Edits apply to composer state immediately, so the paper
  behind updates live. "Kész", Enter (outside multi-line fields), Esc and an
  outside click all close it; nothing is discarded on close because nothing
  was pending. Focus returns to the region button.
- Phone: the same form in the existing `Sheet` (bottom sheet), 44 px
  controls, "Kész" at the bottom.
- Notes are edited inline on the paper (a textarea replaces the text), no
  popover.

One editor is open at a time. Opening a second region closes the first.

Around the paper:

- Stage toolbar: hint text, zoom − / % / +, "Pontos PDF megnyitása".
  Desktop default zoom fits the stage width, capped at 130%.
- Right rail (≥ 1100 px; below that it becomes the sheet behind the
  "n adat hiányzik" chip): "Kiállításhoz még kell" checklist where each row
  focuses and opens its region; the legend; "Nyelv és kiküldés" (document
  language, e-mail on issue, link to Settings › PDF).
- Sticky action bar (the existing `ComposerBottomBar`): missing-count chip or
  "Minden kötelező adat megvan", Nettó / ÁFA / Bruttó, "Piszkozat mentése",
  the "Kiállítás" split button. Unchanged actions and test IDs.

Phone specifics: the paper renders at fit width,
`scale = (windowWidth − 24) / 560` (0.63 at 375 px), and can be pinch-zoomed
or zoomed with the button up to 3×. Text is not meant to be read at fit
width; the regions are the targets. Each region's hit area is at least 44 px
tall (hit slop extends it; neighbouring slops split the gap), and the meta
strip opens one sheet ("Dátumok és fizetés") whichever cell was tapped, with
focus on the tapped field.

### 2.3 Region states

| State | Visual (never colour alone) | When |
|---|---|---|
| Filled | none; dashed blue outline + pencil on hover/focus | user-entered value |
| Default | dotted underline + "ALAP" tag; label suffix "alapértelmezett érték" | value still equals what the composer pre-filled |
| Missing | red outline box, red square "!" badge, red text naming what is needed | required for Kiállítás and empty |
| Error | thicker red outline, "!" badge, the validation message under the region | after a failed Kiállítás / Piszkozat, or an invalid value (due < issue, bad rate) |
| Active | solid blue outline; its popover/sheet is open | being edited |
| Locked | lock icon, default cursor; activating shows the "edit in Settings" popover | seller data, bank account, footer, invoice number |

"Not yet edited" in the owner's words is split in two on purpose: empty
required parts are red; parts the app pre-filled from defaults are valid and
only get the quiet "ALAP" marking, so a new invoice is not a wall of red.

### 2.4 Kiállítás with missing data

"Kiállítás" stays enabled (except for the existing company-profile gate).
Pressing it calls `save("finalize")` as today. If it returns nothing:

1. every region whose status is `missing` or invalid is shown in the Error
   state with its message (all at once, computed by `composerRegions`, not
   only the first one `save()` reported);
2. the action bar shows "A számla még nem állítható ki: n adatot javítani
   kell." with `role="alert"`;
3. focus moves to the first failing region in reading order and its editor
   opens (driven by the hook's existing `focusField`).

The error presentation clears per region as soon as its validator passes.

### 2.5 Table view

Same sections and components as today, restyled:

- Header grid: one card, 12-column grid, 32 px controls, 11 px labels.
  Row 1: Vevő (5), Kiállítás kelte (2), Teljesítés kelte (2), Fizetési
  határidő (3, with the "n nap" suffix). Row 2: buyer summary line with
  "Vevő adatai" (5; opens the existing details panel), Fizetési mód (2),
  Pénznem (2), Számla nyelve (3); Árfolyam appears beside Pénznem for
  non-HUF. Below 820 px container width it collapses to 2 columns, 44 px
  controls on phones.
- Lines: a real table. Columns `#` 28, Megnevezés (flex, min 160), Menny. 64,
  Egység 68, Egységár 108, ÁFA 76, Nettó 108, Bruttó 116, delete 32; 36 px
  rows, borderless cells that show a border on hover/focus; Nettó and Bruttó
  are read-only text. A permanent empty last row adds a line by typing. Tab
  moves cell to cell; Enter in the last row adds a row. Quick-add product
  chips and "+ Tétel" sit in the table footer.
- Notes, e-mail toggle and "További beállítások" share one compact card with
  the totals block on the right.
- Preview: the existing optional side panel (real PDF), toggled by
  "Előnézet", narrower (≈ 310 px at 1440). Its header gets "Szerkesztés itt",
  which switches to PDF view.
- Phone: line items are collapsed rows (description, "4 óra × 18 000 Ft ·
  27%", gross); one row expands in place to the four fields.

Missing/default/error markings use the same visual language on the inputs.

### 2.6 AAM and foreign currency

- AAM (`company.vatExempt`): the paper still prints exactly what the PDF
  prints (ÁFA column "AAM", the exemption text). The editors are simpler: the
  line popover has no ÁFA select, only an "AAM — Minden tétel alanyi
  adómentes" line with "Eltérés" to reveal the select; the table view drops
  ÁFA, Nettó and Bruttó for a single "Összesen" column, and the action bar
  shows only the total. Presentation only: line items keep the
  `vatCategory` that `createEmptyLineItem({ vatExempt })` already sets.
- Non-HUF: the meta strip gains the Árfolyam cell and the totals gain "ÁFA
  összege forintban", both already produced by `buildDocumentContent`. The
  rate is edited in the "Fizetési mód és pénznem" popover, which shows the
  existing MNB states (loading, MNB date, manual, fetch failed). A failed
  fetch with an empty rate makes the Árfolyam cell Missing.

## 3. Field-to-region map

Region ids are the keys of `composerRegions()` (section 6) and the `testID`
suffix (`composer-region-<id>`).

| Region id | On the paper | Composer state it edits | Editor |
|---|---|---|---|
| `docType` | title + tag (top right) | `documentType` | menu (same options as the header segmented control, which stays) |
| `number` | "Sorszám" under the title | none | locked: "kiállításkor kapja" |
| `seller` | header issuer + Kibocsátó block | none (`company`) | locked → `routes.settingsCompany`; Error when `companyProfileIncomplete` |
| `issueDate` | meta: Kiállítás kelte | `issueDate` | Dátumok |
| `fulfillmentDate` | meta: Teljesítés kelte | `fulfillmentDate`, `continuousPerformance` | Dátumok |
| `dueDate` | meta: Fizetési határidő; payment strip due cell | `dueDate`, `deadlineDays` | Dátumok |
| `paymentMethod` | meta: Fizetési mód | `paymentMethod` | Fizetési mód és pénznem |
| `currency` | meta: Pénznem | `currency` | Fizetési mód és pénznem |
| `exchangeRate` | meta: Árfolyam (non-HUF only) | `exchangeRate` (+ source/as-of, read) | Fizetési mód és pénznem |
| `buyer` | Vevő block | `clientId`, `clientName`, `clientTaxNumber`, `clientEuVatNumber`, `clientCountry`, `clientZip`, `clientCity`, `clientAddress`, `clientEmail` (not printed) | Vevő (reuses `PartnerPicker`) |
| `line:<id>` | one row of the items table | that `InvoiceLineItem` via `updateLineItem` / `removeLineItem` | Tétel |
| `addLine` | "+ Tétel hozzáadása" under the table (editor chrome, not printed) | `addLineItem`, `addLineItemFromProduct` | Tétel, empty |
| `totals` | VAT summary + totals + Fizetendő | none (derived) | not interactive |
| `bankAccount` | payment strip: Bankszámlaszám | none (`company.bankAccount`) | locked → Settings |
| `notes` | Megjegyzés block, or "+ Megjegyzés hozzáadása" when empty | `notes` | inline textarea |
| `footer` | footer text | none (PDF template) | locked → `routes.settingsPdf` |
| (rail) | not on the paper | `language`, `emailOnSend` | rail / "Nyelv és kiküldés" sheet |

## 4. Required-field rules

Taken from the existing validators; nothing new is required and nothing is
relaxed. Source: `components/invoices/composer/composer-logic.ts` and
`useInvoiceComposer.save()`.

| Rule (validator) | Blocks draft | Blocks Kiállítás | Region marked | Message key |
|---|---|---|---|---|
| Buyer name non-empty (`validatePartnerStep`) | yes | yes | `buyer` | `invoices.errors.clientRequired` |
| At least one line with a description (`validateLineItemsStep`) | yes | yes | first `line:*` (or `addLine`) | `invoices.errors.lineItemRequired` |
| Non-HUF: positive exchange rate (`validateExchangeRateInput`) | yes | yes | `exchangeRate` | `…exchangeRateRequired` / `…exchangeRateInvalid` |
| Due date not before issue date (`validateDueDate`) | yes | yes | `dueDate` (Error, never Missing) | `invoices.errors.dueBeforeIssue` |
| Buyer zip + city + address (`validateBuyerAddressStep`), not for díjbekérő | no | yes | `buyer` | `invoices.errors.buyerAddressRequired` |
| Buyer e-mail when sending (`shouldSendOnAction` + empty e-mail) | no | only "Kiállítás és küldés" or e-mail toggle on | `buyer` | `invoices.errors.clientEmailRequired` |
| Seller profile complete (`isCompanyProfileComplete`) | no | yes (buttons disabled today) | `seller` | `invoices.composer.companyProfileIncomplete` |

The red "!" marks everything that blocks **Kiállítás** for the current
document type. The chip counts those regions. The draft button's own
blockers are the first four rows; the chip's sheet says which of the missing
items also block a draft.

Not required, never red: tax number, EU VAT number, country, notes, line
comment, language, fulfilment date (falls back to the issue date).

## 5. Persistence of the view choice

One value per user, stored with the other billing defaults on the user's
company row (the company row is per user: `company.userId`).

- DB: `companies.default_composer_view text` nullable, values `pdf` |
  `table`; null means `pdf`. Additive; the builder edits `db/schema.ts` and
  runs `drizzle-kit generate` only (watch the known `0016` migration number
  collision; Ship runs `db:push`).
- `lib/companies/billing-settings.ts`: `COMPOSER_VIEWS`, `ComposerView`,
  `isComposerView`, `defaultComposerView?: ComposerView` on `BillingSettings`,
  one more `enumField` in the sanitizer. The company API and `useCompany`
  already round-trip `BillingSettings`.
- Settings → Számlázási beállítások: new section "Alapértelmezett
  számlaszerkesztő nézet" with two radio cards, saved by the page's existing
  `SaveBar`.
- Composer: initial view = `company.defaultComposerView ?? "pdf"` once the
  company has loaded (render the page skeleton, not a view, until then, so
  the view does not flip). The header switch changes the local view at once
  and saves the same field in the background
  (`save({ defaultComposerView })`, no toast). A failed save keeps the local
  choice for the session and is retried on the next switch; it never blocks
  editing. So "remembered" and "default in Settings" are the same value, and
  it follows the user across devices.

No AsyncStorage / localStorage copy (AGENTS.md §8).

## 6. Component plan (Sonnet build)

Rule for the build: no validator, total, VAT, numbering or payload logic is
copied. New code may call the existing functions and read
`InvoiceComposerState`; `save()` and the payload stay byte-identical.

New, pure (`components/invoices/composer/`):

- `composer-regions.ts`
  - `type RegionId`, `type RegionStatus = "filled" | "default" | "missing" | "error" | "locked"`.
  - `composerRegions(input): { regions: Record<RegionId, { status; messageKey? }>; missingForIssue: RegionId[]; missingForDraft: RegionId[] }`.
    `input` is a pick of composer state plus `company`, `today`,
    `attempted: boolean`. It calls `validatePartnerStep`,
    `validateBuyerAddressStep`, `validateLineItemsStep`, `validateDueDate`,
    `validateExchangeRateInput`, `requiresCompleteBuyerAddress`,
    `isCompanyProfileComplete`. `attempted` turns `missing` into `error`.
  - Default detection by equality, no new hook state: `issueDate === today`;
    `fulfillmentDate === today`; `dueDate === addDaysIso(issueDate,
    company.defaultPaymentTermDays ?? 8)`; `paymentMethod ===
    (company.defaultPaymentMethod ?? "transfer")`; `currency ===
    (company.defaultCurrency ?? "HUF")`; `language ===
    (company.defaultLanguage ?? "hu")`; `notes === company.defaultNote`; a
    line's VAT equal to what `createEmptyLineItem({ vatExempt,
    defaultVatRate })` gives. In edit mode nothing is "default".
  - `regionForFocusField(focusField)`: `clientName` / `clientZip` → `buyer`,
    `exchangeRate` → `exchangeRate`, `dueDate` → `dueDate`,
    `lineItem-<n>-description` → that line.
- `composer-view.ts`: add `paperScaleForWidth`, `PAPER_MAX_SCALE = 1.3`,
  `RAIL_MIN_WIDTH`.
- `grid-columns.ts`: new widths (section 2.5) and an `aam` column set;
  `ROW_LAYOUT_MIN_WIDTH` re-derived from them.

New, presentational:

- `components/invoices/paper/InvoicePaper.tsx` (+ `.web.tsx` only if the
  transform/zoom needs DOM): renders a `DocumentContent` with a
  `PaperVariant`; takes `renderRegion(id, children)` so the same paper can be
  used read-only elsewhere later. Built from `Box`/`Text` with `className`;
  no style arrays.
- `PaperRegion.tsx`: the button wrapper (state visuals, badge, label,
  `aria-describedby` for the message, hit slop).
- `ComposerPdfView.tsx`: stage, toolbar, rail, which editor is open, focus
  return. Gets `composer` (the hook result) as its only data prop.
- `RegionEditor.tsx`: popover on desktop, `Sheet` on phone.
- Editors, each a thin form over existing pieces:
  `BuyerEditor` (wraps `PartnerPicker` + the address fields from
  `StepPartner`), `DatesEditor` and `PaymentCurrencyEditor` (fields lifted
  out of `StepDatesPayment` into shared field components that both views
  import), `LineItemEditor` (wraps `LineItemRow` in its stacked layout +
  `ItemSelect`), `LockedRegionInfo`.
- `ComposerViewSwitch.tsx`, `ComposerTodoRail.tsx`.

Changed:

- `InvoiceComposer.tsx`: read/write the view, render the switch (via a new
  `headerActions` slot on `ComposerPage`), choose the body, pass
  `attempted`.
- `ComposerPage.tsx`: `headerActions` slot; in PDF view the "Előnézet"
  button is replaced by the toolbar's "Pontos PDF megnyitása" (same
  `renderPreview`, opened as a sheet).
- `ComposerBottomBar.tsx`: optional missing-count chip; VAT cell.
- `StepPartner`, `StepDatesPayment`, `StepLineItems`, `LineItemRow`,
  `ComposerSection`: dense styling per section 2.5; behaviour and test IDs
  kept.
- `app/(app)/settings/billing.tsx`, `lib/companies/billing-settings.ts`,
  `db/schema.ts`, the company mapper/API route, `lib/i18n/locales/{hu,en}.ts`.

Paper data: `InvoicePaper` gets its content from
`buildDocumentContent({ invoice: composer.draftInvoice, company, buyer,
template })`, the same context shape the draft-preview route builds for the
draft PDF (`lib/invoices/build-pdf-context.ts`), so every printed string has
one source. The template comes from the existing `usePdfTemplate` hook; `legacy` maps to `frame` exactly as
`paperVariant()` does.

Suggested slices (one queue item, branch and PR each):

1. View preference: column, `billing-settings`, Settings section, header
   switch that for now toggles between the current composer and a "coming"
   stub hidden behind the default `table`. Ships dark.
2. Dense table view.
3. `InvoicePaper` + `composerRegions` + PDF view on desktop; flip the default
   to `pdf`.
4. PDF view on phone (sheets, zoom, hit slop).

New i18n keys (hu + en in the same change): `composer.view.pdf`,
`composer.view.table`, `composer.view.switchLabel`,
`composer.region.state.{default,missing,error,locked}`,
`composer.region.<id>.label` and `.missing` texts,
`composer.todo.{title,allDone,missingCount,fixCount}`,
`composer.pdf.{hint,openExactPdf,zoomIn,zoomOut,editHere}`,
`composer.locked.{seller,bank,footer,number}`,
`settings.billing.composerView.{title,hint,pdf,pdfHint,table,tableHint,note}`.

## 7. Accessibility

- Every region is a real button with a name of the form
  "<field>: <value> — <state>", e.g. "Vevő — kötelező, még hiányzik".
  Locked regions are still focusable so the "edit in Settings" route is
  reachable by keyboard.
- Focus order follows the document, not the DOM accident: view switch →
  stage toolbar → docType → seller → issueDate → fulfillmentDate → dueDate →
  paymentMethod → currency → (exchangeRate) → buyer → line 1 … line n → add
  line → bankAccount → notes → footer → rail → action bar. The header's left
  (issuer) and right (title) blocks are the only place where DOM order must
  be set deliberately.
- Enter/Space opens the editor; focus moves to its first field (or the field
  matching the clicked cell); Tab is trapped inside the popover/sheet; Esc or
  "Kész" closes and returns focus to the region. The popover is
  `role="dialog"` with the region name as its label.
- The red state is never colour only: outline box + "!" badge (shape) +
  visible text naming what is missing + the state in the accessible name.
  Missing/invalid inputs inside editors set `aria-invalid` and
  `aria-required`. The default state is a dotted underline + "ALAP" text.
- Error summary in the action bar is `role="alert"`; the missing-count chip
  is a button that opens the list and is updated politely
  (`aria-live="polite"`), not on every keystroke.
- Contrast: red text `#8C1D18` on `#FEF4F3` and badge `#B3261E` with white
  "!" pass 4.5:1; the dotted underline `#5C74B0` passes 3:1 against white.
  The paper stays white in dark mode (as the PDF does); the stage and chrome
  follow the theme.
- Zoom buttons have labels; pinch zoom is never the only way to zoom. Region
  targets are ≥ 44 px tall on touch. Table view: 36 px rows are for pointer
  devices only; touch layouts use 44 px.
- Reduced motion: popover and sheet open without animation when the OS asks.

## 8. Test plan

Unit (`*.test.ts`):

- `composer-regions.test.ts`: empty new invoice → `buyer` and first line
  missing, dates/payment/currency/language default; name without address →
  `buyer` missing for issue but not for draft; díjbekérő → address not
  required; due before issue → `dueDate` error; EUR without rate →
  `exchangeRate` missing, HUF → region absent; changing the due date →
  `filled`; `attempted` escalates to `error`; edit mode → no `default`;
  incomplete company → `seller` error; `regionForFocusField` mapping. A
  parity case asserts that for a set of fixtures `missingForDraft` is empty
  exactly when the hook's `save("draft")` validators all pass, so the two
  can not drift.
- `billing-settings.test.ts`: `defaultComposerView` accepts `pdf`/`table`,
  rejects others, absent stays absent.
- `grid-columns.test.ts`: new widths, AAM set, fixed-width sum.
- `composer-view.test.ts`: `paperScaleForWidth` (375 → 0.627, capped 1.3).

Component (`*.test.tsx`, `apiFetch` and `@/db` mocked):

- `InvoicePaper.test.tsx`: every string of `buildDocumentContent` for the
  HUF, AAM and EUR fixtures is rendered (the same matrix as
  `document-mandatory.test.ts`), so the paper and the PDF print the same
  content.
- `ComposerPdfView.test.tsx`: region opens its editor; editing the buyer
  updates the paper; Esc returns focus; failed Kiállítás marks all failing
  regions and focuses the first; locked seller shows the Settings link;
  chip count matches; AAM line editor has no VAT select until "Eltérés".
- `InvoiceComposer.test.tsx`: initial view from the company default; the
  switch keeps entered data; the switch calls `save({ defaultComposerView })`;
  a failing save does not change the view; existing save/finalize tests run
  unchanged in both views (parametrise the describe).
- `StepLineItems` / `LineItemRow` / `StepDatesPayment` tests: updated for the
  dense layout, same behaviours.
- `billing` settings screen: the radio cards load, change, save.

E2E (Playwright, `e2e/web`, 1440 and 375, drafts only on the shared DB):

- New invoice opens in PDF view; fill buyer via popover, add a line, issue
  is blocked without an address and the buyer region shows the error; add
  the address; save as draft.
- Switch to table view and back: values persist; reload: the last view is
  used; change the default in Settings: a new invoice opens in it.
- Phone: tap a region → sheet; no horizontal page scroll in either view.
- Axe pass on both views; a keyboard-only run through the focus order.

No test calls NAV; finalize paths stay on mocked API responses as today.

## 9. Open questions

1. **In-app paper vs the real PDF.** Click-to-edit needs a DOM/RN paper. On
   2026-09-22 a separate HTML preview was removed because it drifted from the
   PDF (`InvoicePdfPreview.tsx` header). This spec re-introduces a second
   renderer, with one content source (`buildDocumentContent`), shared tokens,
   a content-parity test and an always-available "Pontos PDF megnyitása".
   Pixel-level drift (wrapping, page breaks, long invoices that run to two
   pages) is still possible. Owner to accept this, or choose the alternative:
   rasterise the real PDF and overlay hit boxes exported by `render-paper.ts`
   (exact, but slower, web-first and a much larger build).
2. **Multi-page invoices.** The paper is drawn as one growing sheet (no page
   breaks). Enough for the editor? The exact PDF shows the real pagination.
3. **Does the header switch overwrite the Settings default** (as specified),
   or should it only remember the last view on this device and leave the
   Settings value alone?
4. **"ALAP" by equality.** A user who deliberately keeps today's date still
   sees "ALAP". Acceptable, or track "confirmed" per field (new hook state)?
5. **Brief vs main.** The brief says the preview is now open by default on
   desktop; on `origin/main` `ComposerPage` still starts closed. With PDF
   view as default this is moot there; for table view, should "Előnézet"
   start open at ≥ 1100 px?
6. **AAM source of truth.** The composer uses `company.vatExempt`; Settings
   also stores `vatRegime = "aam"`. This spec keys the simplified UI on
   `vatExempt` only. Should the two be reconciled first? (Tax-profile
   semantics: needs the owner, not a builder decision.)
7. **Document type on the paper.** Keep the header segmented control and the
   clickable title, or only one of them?
8. **Canvas width.** Phone boards are 375 px as briefed; earlier boards on
   this canvas use 390 px.
9. **Receipts (nyugta)** keep the current composer. Follow-up or never?
