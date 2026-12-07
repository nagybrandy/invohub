# Compact Főoldal and invoice composer — density pass (2026-12-07)

Status: design spec, ready to build. Source: owner feedback ("looks very bad,
lots of empty space, not compact") and the measured audit in
[`docs/audits/2026-12-07/REPORT.md`](../audits/2026-12-07/REPORT.md).

This is a **density and layout pass, not a restyle**. Dóri's 2026-11 redesign
stays the baseline: same tokens, type scale, colours, card style, copy. No new
dependencies. No change to invoice, tax, NAV or marketing logic. Do not touch
`api/index.ts` or `lib/domain-routing.ts`.

File and line references are against `origin/main` at `eef3036`.

## Canvas

Claude Design canvas `3ebeeba0-197d-4fe2-85e7-6f1304a1f34b`, version
`1796636472-ac3d`, row "Tömörítés 2026-12-07" (the last row). Existing artboards
are untouched.

| Artboard | Desktop 1440 | Mobile 375 |
|----------|--------------|------------|
| Dashboard with data | [`CompactDashboard`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactDashboard) | [`CompactDashboardMobile`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactDashboardMobile) |
| Dashboard zero state | [`CompactDashboardEmpty`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactDashboardEmpty) | [`CompactDashboardEmptyMobile`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactDashboardEmptyMobile) |
| Composer PDF view, empty | [`CompactComposerPdf`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerPdf) | [`CompactComposerPdfMobile`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerPdfMobile) |
| Composer PDF view, 2 lines | [`CompactComposerPdfFilled`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerPdfFilled) | [`CompactComposerPdfFilledMobile`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerPdfFilledMobile) |
| Composer table view, preview open | [`CompactComposerTable`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerTable) | [`CompactComposerTableMobile`](https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA#artboard-CompactComposerTableMobile) |

The artboards are the layout reference. Where an artboard and this document
disagree on a pixel, this document wins; where either disagrees with a token in
the app, the app's token wins.

## Targets

| Measure | Now | Target |
|---------|-----|--------|
| Dashboard 1440: top of "Legutóbbi számlák" | y=725 | y ≤ 420 |
| Dashboard: next-step card (2 / 3 rows) | 257 / 286px | ≤ 170 / ≤ 200px |
| Dashboard 375: recent invoice row | ~115px | 64px |
| Dashboard 375: two stat cards | 139px, side by side | one card, ~90px |
| Composer 1440: paper top | y≈243 | y ≤ 200 |
| Composer 1440: "+ Tétel hozzáadása" | below the sheet (y≈1290) | y ≤ 180, above the fold |
| Composer bottom bar, desktop / phone | 124 / 178px | 68 / ~98px |
| Composer 375: visible paper window | 287px | ≥ 480px (the whole A4 at 60%) |
| Table view 1440, preview open: line item | 185px card | ~46px row |
| Table view 375: line item | ~307px | ≤ 200px |
| View switch right edge | up to x=1597 at 1440 | always inside the viewport |

## Breakpoints (unchanged definitions)

`phone` ≤ 700 < `tablet` < 1100 ≤ `wide` (`lib/theme/layout.ts:41`). Container
widths are measured with `useMeasuredWidth`, as today.

| Rule | Width | Value |
|------|-------|-------|
| Dashboard two-column grid | top-row container ≥ `LAYOUT.wideMin` (1100) | left `flex-1`, right `w-[340px]` |
| Dashboard recent list as table | list container ≥ 720 (new `LAYOUT.dashboardTableMin`) | NAV column hidden while ≤ 820 |
| Composer rail beside the paper | window ≥ `RAIL_MIN_WIDTH` (1100), unchanged | `w-[300px]`, sticky |
| Dense item row, full columns | items container ≥ 824, unchanged | 9 columns |
| Dense item row, medium columns | items container 680–823, new | 8 columns, no Nettó column |
| Stacked items | items container < 680 (AAM: < 624) | compact two-line card |

---

## Slice A — Composer (build first)

Highest value: it contains the one real bug (finding 2) and the worst scroll
(finding 3).

### A1. View switch no longer grows (finding 2, bug)

`components/ui/segmented-control/index.tsx`

- Add a prop `fit?: boolean` (default `false`): the control is as wide as its
  labels.
- `:118-124` track: when `fit`, use `w-auto shrink-0 self-start` instead of
  `w-full` and skip `max-w-[520px]`.
- `:139` segment: when `fit`, use `flex-none px-3` instead of
  `min-w-0 flex-1 px-3`. Labels stay `numberOfLines={1}`.
- Default behaviour is unchanged, so every other call site keeps its look.

`components/invoices/composer/ComposerViewSwitch.tsx:19` passes `fit`.

`components/invoices/composer/ComposerPage.tsx`

- `:97` right-hand `HStack`: add `shrink-0`.
- `:94` title: add `numberOfLines={1}` on phones (see A2 for the phone title).

Phone labels: the switch shows "PDF" and "Táblázat" on phones
(`composer.view.pdfShort`, new, hu "PDF" / en "PDF"); the option's
`accessibilityLabel` stays the full "PDF nézet".

### A2. Less chrome above the content (finding 4)

`components/invoices/composer/ComposerPage.tsx`

- `:88-90` breadcrumb wrapper: `pt-4` → `pt-3`. On phones do not render the
  breadcrumb row at all.
- Phones get a back button as the first child of the action bar row (`:93`):
  `Pressable` 44×44, `ChevronLeft` size 22, `accessibilityRole="link"`,
  `accessibilityLabel` = the parent crumb's label, target =
  `parentBreadcrumb(breadcrumb)` from `components/layout/Breadcrumb.tsx:27`,
  `testID="composer-back"`. Action bar padding on phones: `pl-1.5 pr-4`.
- `:92` action bar: `pb-3 pt-2` → `pb-2 pt-1`.
- New optional prop `phoneTitle?: string`. On phones the heading shows
  `phoneTitle ?? title` with `text-xl font-bold`, one line, and
  `accessibilityLabel={title}`. `InvoiceComposer.tsx:276` passes "Új számla" for
  a new invoice and "Szerkesztés" for an edit; `app/(app)/receipts/new.tsx:226`
  passes "Új nyugta". New keys `composer.phoneTitle.{new,edit,receipt}` in
  `hu.ts` and `en.ts`.
- Desktop keeps the breadcrumb and the full title.

### A3. One toolbar above the paper (findings 3, 4, 5)

`components/invoices/composer/ComposerPdfView.tsx`

Replace the stage toolbar (`:312-338`) and the three editor-chrome rows under
the paper (`:409-435`) with one toolbar row above the paper:

```tsx
<Box role="toolbar" accessibilityLabel={t("composer.pdf.toolbarLabel")}
     className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
  <Box className="flex-row items-center gap-2">  {/* add links */}
    addLine · notes (only while `list && !notesOnPaper`) · dispatch
  </Box>
  <Box className="flex-row items-center gap-2">  {/* view tools */}
    zoom out · NN% · zoom in · "Pontos PDF megnyitása"
  </Box>
</Box>
```

- The three add links are still `RegionHotspot`s with the same `id`, `ref`,
  `status`, `onPress` and testIDs (`composer-region-addLine`,
  `composer-region-notes`, `composer-region-dispatch`), so `openRequest`, the
  "missing" jump and the existing tests keep working.
- `components/invoices/composer/RegionHotspot.tsx:120-136` (the in-flow chrome
  variant): add a prop `inline?: boolean`. When set, the `Pressable` is
  `min-h-11 justify-center` (44px hit area, no `self-stretch`) and its child is a
  36px chip: `h-9 flex-row items-center gap-1.5 rounded-control border
  border-line-strong bg-surface px-3`, label `text-[13px] font-semibold
  text-primary`. In the `missing` state the chip uses the existing missing
  outline and wash plus the existing "!" badge inline after the label. Focus
  ring unchanged.
- Labels: "+ Tétel hozzáadása" (existing `composer.region.label.addLine`),
  "+ Megjegyzés" (new `composer.pdf.addNoteShort`; `accessibilityLabel` keeps
  `composer.pdf.emptyNotes`), "Nyelv és kiküldés" (existing).
- Hint (`:313`): no longer a `w-full` row.
  - Rail beside (window ≥ 1100): the hint moves into the rail, under the
    "Kiállításhoz még kell" card: `text-[13px] leading-[19px] text-muted-ink`.
  - Tablet (701–1099): one line under the toolbar, same classes.
  - Phone: one line under the toolbar, `text-xs text-muted-ink`, with the new
    shorter copy `composer.pdf.hintShort`: "Koppints a számla egy részére a
    szerkesztéshez." / "Tap any part of the invoice to edit it."
- Phone toolbar: a single 44px row in a horizontal `ScrollView`
  (`showsHorizontalScrollIndicator={false}`,
  `contentContainerClassName="items-center gap-2 px-4"`, wrapper `-mx-4`), in
  this order: "+ Tétel" (new `composer.pdf.addLineShort`, full
  `accessibilityLabel`), "+ Megjegyzés", "Nyelv és kiküldés", zoom, "Pontos PDF"
  (new `composer.pdf.openExactPdfShort`). The add links are visible without
  scrolling; zoom and the exact PDF are one swipe away.
- Paper centred: `:341` add `items-center` to the grey stage while the paper is
  narrower than the stage (when the `ScrollView` at `:343` is not horizontal).
  `PAPER_MAX_SCALE` stays 1.3; the ~80px of grey becomes two even margins.
- Rail (`:440`): `w-[300px] shrink-0 sticky top-16`, containing the todo card
  and the hint. `sticky` is the same web-only class `ComposerPage.tsx:125`
  already uses. The todo card itself is unchanged.
- `:437` (`todo` under the paper on tablets) is unchanged.

Result at 1440×900: breadcrumb 32 + action bar 50 + toolbar 44 + gap 8 puts the
paper's top edge at y≈195, and the add links at y≈160.

### A4. Slim bottom bar (finding 6)

`components/invoices/composer/ComposerBottomBar.tsx:41-79`

Desktop and tablet — one row, 68px:

```
[ summary chip | error ]  │  Nettó összesen   Bruttó összesen        [Piszkozat mentése] [Kiállítás ▾]
                             318,000 Ft        403,860 Ft
```

- Outer `:42`: `py-3` stays. Inner `:45`: `gap-3` column → one
  `flex-row flex-wrap items-center gap-x-5 gap-y-2 min-h-11` row.
- Slot 1: the `error` text if present (`max-w-[360px]`, two lines max, same
  classes and `accessibilityRole="alert"`), otherwise `summary`. After it a
  divider `h-8 w-px bg-line` (only when slot 1 is rendered).
- Totals `:61-76` unchanged, then a `flex-1` spacer, then the actions.
- The table view has no summary: totals start at the left edge, as today.

Phone — two rows, ~98px plus the safe-area inset:

```
[ 1 adat hiányzik ]                 nettó 318,000 Ft   Bruttó 403,860 Ft
[   Piszkozat mentése   ] [      Kiállítás      ▾ ]
```

- Outer: `pt-2 pb-2.5`, `gap-2`.
- Row 1 `flex-row items-center justify-between gap-2 min-h-7`: left the
  summary (or the error, which may wrap to two lines); right
  `flex-row items-baseline gap-2`: "nettó {{amount}}" `text-xs text-muted-ink`
  (omitted when `net` is undefined), "Bruttó" `text-[13px] text-muted-ink`, the
  gross amount `text-base font-bold` (keeps `testID="composer-bottom-gross"`).
  Without a summary (table view) the "nettó" text takes the left slot.
- Row 2: the actions, each `flex-1`, 44px high (the existing `phone:flex-1`).
- New keys `invoices.totals.netInline` ("nettó {{amount}}" / "net {{amount}}")
  and `invoices.totals.grossShort` ("Bruttó" / "Gross").
- Add `paddingBottom` from `useSafeAreaInsets().bottom` on phones, because the
  tab bar no longer sits under the bar (A5).

Summary chip (`InvoiceComposer.tsx:387-401`): the missing-count becomes a pill —
`h-[26px] flex-row items-center gap-1.5 rounded-full bg-err-wash px-2.5`, text
unchanged — inside the existing `Pressable`, which keeps `min-h-11` for the hit
area and gets `-my-2` so the row stays 28px on phones. The "all done" text gets
the same pill in the `ok` wash. `testID="composer-missing-chip"` stays.

### A5. No tab bar on composer routes, phones only (finding 6)

- `lib/app-navigation.ts`: new `hidesTabBar(pathname: string): boolean`, true for
  `/invoices/new`, `/invoices/<id>/edit` and `/receipts/new` (the three routes
  that render `ComposerPage`).
- `components/navigation/AppShell.tsx:199`: render `MobileTabBar` only when
  `!hidesTabBar(pathname)`. `MobileAppHeader` stays.
- Leaving the composer on a phone: the back button from A2.

### A6. Table view, desktop: one row per item beside the preview (finding 8)

The preview stays open by default and stays 420px (owner decision 2026-12-05).
The items table gets a narrower column set for a 680–823px container instead.

`components/invoices/composer/grid-columns.ts`

- New `DENSE_GRID_COLUMNS_MEDIUM`:

  | key | width | className |
  |-----|-------|-----------|
  | index | 24 | `w-[24px]` |
  | description | grows, min 164 | `min-w-[164px] flex-1` |
  | quantity | 56 | `w-[56px]` |
  | unit | 64 | `w-[64px]` |
  | unitPrice | 100 | `w-[100px]` |
  | vat | 72 | `w-[72px]` |
  | gross | 112 | `w-[112px] items-end` |
  | actions | 32 | `w-[32px] items-center` |

  Fixed 460 + seven 8px gaps 56 + description 164 = **680**.
- The Nettó column is dropped in this set; the Bruttó cell shows the gross amount
  with the "nettó 222,000 Ft" sub-line (`text-[11px] text-muted-ink`) that the
  stacked layout already renders. No amount is lost.
- New `rowMinWidth(columns)` = fixed widths + gaps + the description minimum.
  Replace the hard-coded `DENSE_ROW_LAYOUT_MIN_WIDTH` (`:70`) by
  `rowMinWidth(DENSE_GRID_COLUMNS)` (still 824).
- New `denseColumnsForWidth(width, aam)`: full set from 824, medium set from
  680, otherwise `null` (stacked). AAM keeps its own set
  (`DENSE_GRID_COLUMNS_AAM`), which fits from `rowMinWidth` = 624.
- `lineItemLayoutForWidth` (`:76`) returns `"row"` whenever a column set fits.

`components/invoices/composer/StepLineItems.tsx:83-84` picks the columns with
`denseColumnsForWidth(width, aam)`; the header line (`:119-135`) already maps
over `columns`.

`components/invoices/composer/LineItemRow.tsx:308-319` (dense row): in the medium
set the `gross` cell renders gross + the nettó sub-line; row `min-h-[46px]`,
`items-center`.

`components/invoices/composer/composer-view.ts:62`: delete the unused
`ITEM_ROW_MIN_WIDTH`.

At 1440 with the sidebar expanded the form column is 700px: "Megnevezés" gets
184px. Long descriptions are ellipsised while not focused; the full text is in
the preview beside it.

### A7. Table view, phone: shorter line item (finding 11)

`components/invoices/composer/LineItemRow.tsx:338-392`, `compact` branch only:

- `:340` `gap-3 py-3` → `gap-2 py-2.5`.
- Numbers row (`:351`): Menny. `w-14`, Egység `w-[68px]` (was 76), Egységár
  `min-w-[88px] flex-1` (was 96), ÁFA `w-[84px]` (was 100). At a 343px container
  all four fit on one line; `flex-wrap` stays as the fallback for 320px phones.
- Footer row replaces the dashed total line (`:382-390`):
  `flex-row items-center justify-between gap-3 min-h-9` — left the
  "Megjegyzés a tételhez" toggle (`composer.itemNoteAdd`, moved out of
  `descriptionField`, `:167`, for this branch only; it still opens the comment
  field under the description and hides once the note is open), right the
  amount: gross `text-[15px] font-bold` over "nettó …" `text-[11px]
  text-muted-ink`, right-aligned. Keep `testID="lineItem-N-total-line"` on the
  row.
- Field labels stay. Inputs stay 38–40px high; the delete button keeps its 44px
  hit area.

---

## Slice B — Dashboard

### B1. Two columns on wide containers (finding 1)

`app/(app)/dashboard/index.tsx:188-237`

Rename `threeColumns` → `twoColumns` (same condition, `:59`). When true:

```tsx
<HStack className="items-start gap-4" testID="dashboard-grid">
  <VStack className="min-w-0 flex-1 gap-3" testID="dashboard-col-main">
    <HStack className="items-stretch gap-4">
      <Box className="min-w-0" style={{ flex: 1.4 }} testID="dashboard-col-outstanding">{hero}</Box>
      {/* with outstanding > 0: stacked; with outstanding === 0: side by side */}
      <Box className={hasOutstanding ? "min-w-0 gap-4" : "min-w-0 flex-row gap-4"}
           style={{ flex: hasOutstanding ? 1 : 2 }} testID="dashboard-col-stats">
        {receivedCard}{vatCard}
      </Box>
    </HStack>
    <RecentInvoices … />
  </VStack>
  <Box className="w-[340px] shrink-0" testID="dashboard-col-next-steps">
    {React.cloneElement(nextActions, { showTitle: false })}
  </Box>
</HStack>
```

- `RecentInvoices` (`:231-237`) renders inside the left column when
  `twoColumns`, and in its current place otherwise.
- `UsageCard` and `M2mDemoCard` stay full width under the grid.
- The `< 1100` branches (`:205-226`) keep their structure.
- At 1440: left column 788px (hero 450 + stats 322), right 340px. The hero and
  the stacked stats are both ~204px, so nothing is left hanging.

### B2. Recent invoices stay a table in the left column (finding 1 caveat)

`components/dashboard/RecentInvoices.tsx:33`

- `asTable = measured && width >= LAYOUT.dashboardTableMin` (new, 720, in
  `lib/theme/layout.ts`), and pass `layout="table"` so the shared list does not
  fall back to cards at 788px.
- Hide the NAV column while the list is ≤ `LAYOUT.listCardsMax`: new optional
  prop `hiddenColumns?: ("nav")[]` threaded through
  `components/invoices/InvoiceListTable.tsx` to
  `components/lists/InvoiceList.tsx:178-184`. A rejected NAV submission is still
  surfaced by the NAV next-step card on the same screen and by the Számlák list.
- The Számlák list (`app/(app)/invoices/index.tsx`) is not changed.

### B3. Compact next-step cards (finding 7)

`components/dashboard/NextActionsCard.tsx`

- `CardFrame` (`:186-205`): `h-full gap-3 px-5 py-[18px]` → `gap-2 px-5 py-4`.
  Header row: icon circle `h-6 w-6` with a 14px icon (critical: icon 20), label,
  then a right-aligned text link "Megnyitás →" (`text-[13px] font-semibold
  text-primary`, `ArrowRight` 14). The link is a `Pressable` with
  `accessibilityRole="link"`, `min-h-11 -my-2 justify-center`, and the existing
  long string as `accessibilityLabel` ("Lejártak megnyitása", "Piszkozatok
  megnyitása", …). Keep the existing testIDs (`next-step-bank-open` etc.) on it.
- Remove the full-width secondary buttons (`:327`, `:365`, `:425`) and the
  `actions` row (`:203`); drop `flex-1` from the rows wrapper (`:202`).
- Title (`:201`) unchanged.
- `InvoiceRow` (`:235-246`): `min-h-10 py-1.5` → `min-h-8 py-1 phone:min-h-11`,
  one line: name, then "· 73 napja" inline in the warn colour, amount right.
- Bank card: header link text is the existing "Párosítás". NAV-error card: the
  header link opens the first rejected invoice; "Mind megnézem" stays as a text
  link under the rows when there is more than one. It keeps its critical border.
- New key `home.nextSteps.openShort` ("Megnyitás" / "Open").
- The overdue card stays: the hero shows totals, the card names the invoices.

### B4. Hero spacing and zero state (findings 10, 12)

`components/dashboard/OutstandingCard.tsx`

- `:65` `py-5` → `py-4`; add `phone:px-4`.
- `:102` bar `mt-6 h-4` → `mt-4 h-3` (segments `h-3`, outer radius 6).
- `:132` legend `mt-3 gap-y-1` → `mt-2 gap-y-0.5`.
- When `outstanding <= 0`: render neither the empty bar (`:129`) nor the legend
  (`:132-153`). The card then ends after "Nincs kifizetetlen számla." (~112px).

### B5. One stat card on phones (finding 10)

New `components/dashboard/DashboardStatList.tsx`, used when
`breakpoint === "phone"` instead of the two side-by-side `DashboardStatCard`s
(`index.tsx:221-224`):

- One `Card`, `gap-0 p-0 overflow-hidden`; two rows, the second with
  `border-t border-line`.
- Row: `min-h-11 flex-row items-center justify-between gap-3 px-4 py-1.5`.
  Left: label `text-[13px] font-medium text-ink` (+ the info button, 18px
  circle, 44px hit area) over the sub-line `text-xs text-muted-ink`. Right:
  amount `text-[17px] font-bold` + unit `text-xs font-semibold text-muted-ink`.
- Row testIDs stay `dashboard-stat-received` and `dashboard-stat-vat`; the info
  button and tooltip testIDs stay.
- Loading: two skeleton rows of the same height.

### B6. Two-line recent rows on phones (finding 9)

New `components/dashboard/RecentInvoiceRow.tsx`; `RecentInvoices.tsx:66-75`
renders these inside one `Card` (`overflow-hidden`, `border-t border-line`
between rows) instead of a stack of `InvoiceCard`s:

- Row: `Pressable`, `min-h-16 justify-center gap-1 px-4`,
  `accessibilityRole="button"`, label "partner, amount, status",
  `testID="dashboard-recent-row"`.
- Line 1: partner `text-[15px] font-semibold` (one line, ellipsis) and the gross
  amount `text-[15px] font-semibold` right.
- Line 2: "KA-2026-00017 · 2026. 12. 01." (`text-xs text-muted-ink`; "Piszkozat"
  in place of the number for a draft) and `InvoiceStatusChip size="sm"` right
  (overdue shows "Lejárt", same rule as the list).
- No kebab menu. The desktop dashboard table already has none
  (`menuItemsFor={() => []}`, `:58`); deleting stays on the Számlák list and the
  invoice page. `onDelete` is dropped from `RecentInvoicesProps`, and
  `handleDeleteInvoice` (`index.tsx:77`) goes with it if nothing else uses it.
- `InvoiceCard` itself is not changed.

---

## What stays unchanged

- All colours, fonts, radii, shadows, icons and copy, apart from the new short
  labels listed above.
- The paper renderer, hotspots on the paper, the region editors (popover and
  sheet), zoom steps, `PAPER_MAX_SCALE`, the 300px rail width.
- The preview column: 420px, open by default from 1100px.
- Composer state, validation, save / issue flows, NAV submission, PDF output.
- The full dense table (≥ 824px) and the non-dense receipt composer rows.
- Dashboard data, the hero's links, `UsageCard`, `M2mDemoCard`, `AssistantBar`,
  `DashboardHeader`, and every layout below 1100px other than the compactions
  in B3–B6.
- Sidebar, top strip, `MobileAppHeader`.

## Accessibility

- Every touch target stays ≥ 44px: chips and links that look smaller get their
  height from `min-h-11` on the `Pressable` (with `-my-2` where the row must stay
  short). Pointer-only targets on desktop may be 32–36px, as today.
- Focus order in the PDF view: back, view switch, add links, zoom, exact PDF,
  paper regions, rail, bottom bar.
- The view switch stays one `radiogroup` tab stop with arrow-key roving.
- Shortened labels always keep the full string as `accessibilityLabel`.
- `composer-bottom-summary` keeps `accessibilityLiveRegion="polite"`; the error
  keeps `accessibilityRole="alert"`.
- No colour-only signals are added: the missing state keeps the "!" badge.

## i18n

New keys in **both** `lib/i18n/locales/hu.ts` and `en.ts` (parity test must
stay green): `composer.view.pdfShort`, `composer.phoneTitle.{new,edit,receipt}`,
`composer.pdf.{toolbarLabel,addNoteShort,addLineShort,openExactPdfShort,hintShort}`,
`invoices.totals.{netInline,grossShort}`, `home.nextSteps.openShort`.

## Test plan

TDD per AGENTS.md §9: write each failing test first.

Unit / render (Jest):

| File | Assertions |
|------|------------|
| `components/ui/segmented-control/segmented-control.test.tsx` | `fit` → track has `w-auto shrink-0`, no `w-full` / `max-w-[520px]`; segments `flex-none`; default props unchanged |
| `components/invoices/composer/grid-columns.test.ts` | `rowMinWidth` = 824 / 680 / 624; `denseColumnsForWidth` at 823, 680, 679 (and AAM at 624, 623); `lineItemLayoutForWidth(700, true)` is `"row"` |
| `components/invoices/composer/StepLineItems.test.tsx` | at 700px dense: header has no Nettó column, rows are `lineItem-N-row` |
| `components/invoices/composer/LineItemRow.test.tsx` | medium set: gross cell shows gross and "nettó …"; compact: ÁFA is in `lineItem-N-numbers`, note toggle and total share `lineItem-N-total-line` |
| `components/invoices/composer/ComposerPdfView.test.tsx` | add-line, notes and dispatch hotspots render before the paper inside the toolbar; pressing add-line still calls `addLineItem`; hint is in the rail when beside, short hint on phone |
| `components/invoices/composer/ComposerPage.test.tsx` | phone: no breadcrumb, `composer-back` present and navigates to the parent, `phoneTitle` shown with the full title as label |
| `components/invoices/composer/ComposerBottomBar.test.tsx` (new) | wide: summary and totals in one row; phone: net inline, actions on row 2; error replaces summary; `net` undefined hides the net text |
| `lib/app-navigation.test.ts` | `hidesTabBar` for `/invoices/new`, `/invoices/abc/edit`, `/receipts/new` true; `/invoices`, `/invoices/abc`, `/dashboard` false |
| `components/navigation/AppShell.test.tsx` | tab bar absent on `/invoices/new`, present on `/invoices` |
| `components/dashboard/NextActionsCard.test.tsx` | no secondary button; header link has the long accessible name and calls the same handler; rows single-line |
| `components/dashboard/OutstandingCard.test.tsx` | `outstanding = 0` → no `dashboard-outstanding-bar-empty`, no legend; `> 0` unchanged |
| `components/dashboard/RecentInvoices.test.tsx` | table from 720px without the NAV column; `RecentInvoiceRow`s below; no kebab |
| `components/dashboard/DashboardStatList.test.tsx` (new) | two rows, amounts, info button, skeleton |
| `lib/i18n/locales/parity.test.ts` | green with the new keys |

Playwright layout assertions (use `boundingBox()`):

`e2e/web/invoices.spec.ts` (or a new `e2e/web/composer-layout.spec.ts`)

1. 1440×900, `/invoices/new`: `composer-view-switch` right edge ≤ 1440 on load,
   after adding two lines, and after switching to the table view; its width
   changes by ≤ 1px across those steps.
2. 375×812: `composer-view-switch` right edge ≤ 375; the title is one line
   (height ≤ 32px).
3. 1440×900, no scrolling: `composer-region-addLine` is inside the viewport and
   above `composer-bottom-bar`.
4. `composer-bottom-bar` height ≤ 72px at 1440 and ≤ 112px at 375.
5. 375×812: `mobile-tab-bar` is not visible on `/invoices/new` and is visible
   on `/invoices`.
6. 375×812: `composer-paper-scroll` top ≤ 190px and at least 480px of it is
   above `composer-bottom-bar`.
7. 1440×900, table view, preview open, two lines: `lineItem-0-row` visible with
   height ≤ 52px; no `lineItem-0-stacked`.
8. 375×812, table view: `lineItem-0-stacked` height ≤ 200px.

`e2e/web/dashboard.spec.ts`

9. 1440×900: `dashboard-recent` top ≤ 420px; `dashboard-col-next-steps` is
   340±1px wide and starts to the right of `dashboard-recent`'s right edge.
10. 1440×900: every `next-step-*` card is ≤ 200px high.
11. 375×812: first `dashboard-recent-row` ≤ 68px high; the stat card ≤ 96px.
12. Update `:52`: the bar assertion accepts `dashboard-outstanding-bar` or, for
    a zero balance, only `dashboard-outstanding-count`.
13. Both screens, both sizes:
    `document.scrollingElement.scrollWidth <= window.innerWidth`.

Before marking a slice done: `npm run typecheck`, `npm run test:unit`, and the
two specs above against a local Expo web build.

## Build order

**Slice A — composer** (branch `slice/compact-composer`):
A1 (bug, smallest, ship-blocking) → A3 → A4 → A2 → A5 → A6 → A7.
A1–A5 are the PDF view; A6–A7 the table view. If the slice needs splitting, cut
between A5 and A6.

**Slice B — dashboard** (branch `slice/compact-dashboard`):
B4 → B3 → B1 → B2 → B5 → B6.

Neither slice touches `lib/tax/`, `lib/nav/`, `lib/m2m/`, the database or
marketing, so neither is tax/legal/NAV gated. Reviewer after each slice, as
usual.

## Open questions for the owner

1. **Hiding the bottom tab bar on the composer on phones (A5).** It gives the
   paper 64px more and is what makes the whole A4 fit, but it changes
   navigation: leaving the composer goes through the new back button.
   Recommended: yes. If no, everything else still works; the phone paper window
   is ~470px instead of ~530px.
2. **Table view beside the open preview (A6).** The spec keeps the preview open
   and drops the separate Nettó column between 680 and 823px (the net amount
   moves under the gross). The alternative is to keep all columns and start with
   the preview closed in the table view. Recommended: the medium column set, as
   drawn in `CompactComposerTable`.
