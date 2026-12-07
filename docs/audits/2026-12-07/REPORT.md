# UX audit 2026-12-07 — Főoldal and the invoice composer are not compact

Owner feedback: the dashboard (Főoldal) and the visual invoice composer (PDF
view) "look very bad, lots of empty space, not compact". This report records the
measured problems. The redesign is specified in
[`docs/plans/2026-12-07-compact-dashboard-composer.md`](../../plans/2026-12-07-compact-dashboard-composer.md).

- Viewports: desktop 1440×900 (sidebar expanded, 248px), mobile 375×812.
- Account: the demo company with 6 unpaid invoices, 2 overdue, 8 drafts.
- File and line references are against `origin/main` at `eef3036`.
- Ignore the "Az előnézet nem tölthető be / Failed to fetch" panel in
  `desktop-composer-table-empty.png` and `desktop-composer-table-2items.png`:
  it is an artefact of the audit run, not a product bug.

## Findings

| # | Sev. | Screen | Finding |
|---|------|--------|---------|
| 1 | high | Dashboard, desktop | Three top-aligned columns leave a ~784×320px hole |
| 2 | high (bug) | Composer, all widths | View switch grows and is clipped off-screen |
| 3 | high | Composer PDF view | Add-line / add-note / dispatch sit below the 1030px sheet |
| 4 | medium | Composer PDF view | ~240px of chrome above the paper |
| 5 | medium | Composer PDF view, desktop | Rail mostly empty, ~80px dead grey beside the paper |
| 6 | medium | Composer | Bottom bar 124px desktop / 178px mobile |
| 7 | medium | Dashboard | Next-step cards 257–286px for 2–3 rows |
| 8 | medium | Composer table view, desktop | Line items are 185px stacked cards while the preview is open |
| 9 | medium | Dashboard, mobile | Recent invoices ~115px each |
| 10 | medium | Dashboard | Zero states: 139px stat cards, empty bar and legend |
| 11 | medium | Composer table view, mobile | Line item ~307px |
| 12 | low | Dashboard, mobile | Hero spacing |

### Dashboard

**1. Three-column top row leaves a hole (high).**
`app/(app)/dashboard/index.tsx:193-203` lays out hero | stats | next steps with
`items-start`. The hero is 238px and the stats column 211px, beside a 557px
next-steps column, so a ~784×320px area under the first two columns is empty and
"Legutóbbi számlák" only starts at y=725.
Evidence: [desktop-dashboard-top](screens/desktop-dashboard-top.png),
[desktop-dashboard-scrolled](screens/desktop-dashboard-scrolled.png).

**7. Next-step cards are tall (medium).**
`components/dashboard/NextActionsCard.tsx`: `:189` `gap-3 py-[18px]`, `:191-201`
a label row plus a separate title row, `:239` `min-h-10` rows, and a full-width
secondary button per card (`:327`, `:365`, `:425`). Result: 257px and 286px for
two and three rows. The overdue card also repeats the totals of the hero legend.
Evidence: [desktop-dashboard-top](screens/desktop-dashboard-top.png),
[mobile-dashboard-scrolled](screens/mobile-dashboard-scrolled.png).

**9. Mobile recent invoices (medium).**
`components/dashboard/RecentInvoices.tsx:66-75` reuses the full
`InvoiceCard` (`components/invoices/InvoiceCard.tsx:99`), ~115px per invoice.
Evidence: [mobile-dashboard-bottom](screens/mobile-dashboard-bottom.png).

**10. Zero states (medium).**
On a phone each stat card is 139px (label and sub-line wrap at 164px width).
The hero still draws an empty bar and a "0 Ft · 0 számla" legend when nothing is
outstanding (`components/dashboard/OutstandingCard.tsx:128-153`).
Evidence: [mobile-dashboard-top](screens/mobile-dashboard-top.png).

**12. Mobile hero spacing (low).**
`OutstandingCard.tsx:65` `py-5`, `:102` `mt-6 h-4` bar, `:132` `mt-3` legend.
Evidence: [mobile-dashboard-top](screens/mobile-dashboard-top.png).

### Composer (PDF view is the default)

**2. View switch grows and clips (high, real bug).**
`components/ui/segmented-control/index.tsx:119-121`: the track is
`w-full max-w-[520px]` and every segment is `flex-1` (`:139`), inside a
content-sized `HStack` (`components/invoices/composer/ComposerPage.tsx:97`). The
switch is 200px on load, 370px after "+ Tétel", then 488px with its right edge at
x=1597 on a 1440 viewport, which hides the active pill and the "Előnézet"
button. On a phone it squeezes the title onto three lines.
Evidence: [desktop-composer-pdf-2items](screens/desktop-composer-pdf-2items.png),
[desktop-composer-table-2items-top](screens/desktop-composer-table-2items-top.png),
[mobile-composer-table-2items](screens/mobile-composer-table-2items.png).

**3. Add actions sit below the sheet (high).**
"+ Megjegyzés hozzáadása", "+ Tétel hozzáadása" and "Nyelv és kiküldés" are three
full-width 44px rows after the 1030px A4 sheet
(`ComposerPdfView.tsx:409-435`, `RegionHotspot.tsx:130` `min-h-11 self-stretch`).
Adding a line means scrolling a full page.
Evidence: [desktop-composer-pdf-empty-bottom](screens/desktop-composer-pdf-empty-bottom.png),
[mobile-composer-pdf-empty-bottom](screens/mobile-composer-pdf-empty-bottom.png).

**4. Chrome above the paper (medium).**
Breadcrumb (`ComposerPage.tsx:88-90`), action bar (`:92`), and a `w-full` hint
that pushes the zoom controls to a second line (`ComposerPdfView.tsx:312-313`)
add up to ~240px. On a phone the paper window is only 287px tall at 60% scale.
Evidence: [desktop-composer-pdf-empty](screens/desktop-composer-pdf-empty.png),
[mobile-composer-pdf-empty](screens/mobile-composer-pdf-empty.png).

**5. Rail and dead space (medium).**
The 300px rail (`ComposerPdfView.tsx:440`) is empty below a 98–150px
"Kiállításhoz még kell" block, and ~80px of grey sits to the right of the 728px
paper (`components/invoices/composer/composer-view.ts:11`, `PAPER_MAX_SCALE = 1.3`).
Evidence: [desktop-composer-pdf-empty](screens/desktop-composer-pdf-empty.png).

**6. Bottom bar (medium).**
`ComposerBottomBar.tsx:55-60` puts the summary on its own row and stacks on
phones (`phone:flex-col`): 124px on desktop, 178px on mobile. With the tab bar
(`components/navigation/AppShell.tsx:199`) and the header that is 37% of an 812px
phone.
Evidence: [mobile-composer-pdf-2items](screens/mobile-composer-pdf-2items.png),
[desktop-composer-pdf-2items](screens/desktop-composer-pdf-2items.png).

**8. Table view, desktop (medium).**
The preview is open by default from 1100px (`ComposerPage.tsx:64`, `:125`
`w-[420px]`), which leaves a 700px form column. The dense table needs 824px for
one row per item, so each item is a 185px stacked card instead of a ~46px row.

Correction to the first read of this finding: `ITEM_ROW_MIN_WIDTH`
(`components/invoices/composer/composer-view.ts:62`) is not referenced anywhere.
The live threshold is `DENSE_ROW_LAYOUT_MIN_WIDTH = 824` in
`components/invoices/composer/grid-columns.ts:70`, and it is the sum of the
column widths, so lowering the number alone would crush "Megnevezés" to 36px.
The plan therefore adds a narrower column set instead.
Evidence: [desktop-composer-table-2items-preview](screens/desktop-composer-table-2items-preview.png).

**11. Table view, mobile (medium).**
A line item is ~307px: ÁFA wraps to its own row (`LineItemRow.tsx:351-372`) and
the total has a separate row (`:382-390`).
Evidence: [mobile-composer-table-2items](screens/mobile-composer-table-2items.png).

## All screenshots

Desktop: [dashboard top](screens/desktop-dashboard-top.png) ·
[dashboard scrolled](screens/desktop-dashboard-scrolled.png) ·
[dashboard bottom](screens/desktop-dashboard-bottom.png) ·
[PDF empty](screens/desktop-composer-pdf-empty.png) ·
[PDF empty bottom](screens/desktop-composer-pdf-empty-bottom.png) ·
[PDF after add line](screens/desktop-composer-pdf-after-add-line.png) ·
[PDF line editor](screens/desktop-composer-pdf-line-editor.png) ·
[PDF 2 items](screens/desktop-composer-pdf-2items.png) ·
[PDF 2 items scrolled](screens/desktop-composer-pdf-2items-scrolled.png) ·
[table 2 items top](screens/desktop-composer-table-2items-top.png) ·
[table 2 items preview](screens/desktop-composer-table-2items-preview.png)

Mobile: [dashboard top](screens/mobile-dashboard-top.png) ·
[dashboard scrolled](screens/mobile-dashboard-scrolled.png) ·
[dashboard bottom](screens/mobile-dashboard-bottom.png) ·
[PDF empty](screens/mobile-composer-pdf-empty.png) ·
[PDF empty bottom](screens/mobile-composer-pdf-empty-bottom.png) ·
[PDF after add line](screens/mobile-composer-pdf-after-add-line.png) ·
[PDF line editor](screens/mobile-composer-pdf-line-editor.png) ·
[PDF 2 items](screens/mobile-composer-pdf-2items.png) ·
[PDF 2 items scrolled](screens/mobile-composer-pdf-2items-scrolled.png) ·
[table empty](screens/mobile-composer-table-empty.png) ·
[table 2 items top](screens/mobile-composer-table-2items-top.png) ·
[table 2 items](screens/mobile-composer-table-2items.png) ·
[table 2 items preview](screens/mobile-composer-table-2items-preview.png)
