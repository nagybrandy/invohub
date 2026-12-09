# Plan: the composer PDF view shows the real invoice (a display list from the real renderer)

- Slug: `composer-real-invoice-view`
- Date: 2026-12-05
- Phase: 1. UI only: no change to tax, numbering, NAV or the issued PDF.
- Supersedes: spec `2026-12-05-composer-pdf-view-redesign.md` §2.2 "in-app paper", §6 `InvoicePaper`, and its open questions 1–2.
- Keeps: every UX goal of that spec: regions, popover/sheet, the red "!", ALAP, the rail, the view switch and a11y.

Owner (2026-12-05): what the user edits must be exactly the invoice as issued.

## 1. Where InvoicePaper differs from render-paper today

`render-paper.ts` is the truth: it produces the issued PDF. `InvoicePaper.tsx` is a separate component that tries to look like it, and differs as follows:

- **Fonts**
  - render-paper: the template's `fontStyle` maps to 5 font roles (Stack Sans, Source and Nunito TTFs).
  - InvoicePaper: uses the app's default font, so the Klasszikus and Kerek styles never show.
- **Layout**
  - render-paper: clean, band and frame layouts, each with its own tokens (fills, frames, dividers, rules). `legacy` is drawn by `pdf-legacy.ts`.
  - InvoicePaper: one fixed tinted look; legacy is shown as frame.
- **Logo**
  - render-paper: monogram or own image, sizes S/M/L, left or right. On the right, the title column swaps sides.
  - InvoicePaper: no logo.
- **Header**
  - render-paper: 21 px title that shrinks to fit, tag inline or stacked, "Sorszám: n", and a 2 px ink rule.
  - InvoicePaper: 18 px title, tag below it, the number only, no rule.
- **Meta strip**
  - render-paper: one row; captions tighten, and column widths follow the content.
  - InvoicePaper: flex-wrap, so it can take 2 rows; an extra empty Árfolyam cell.
- **Parties**
  - render-paper: #555 caps captions; box, divider or bottom rule depending on layout; identifiers step down.
  - InvoicePaper: ink-coloured captions and no per-layout styling.
- **Items table**
  - render-paper: numeric columns sized to content; font shrinks from 10 to 8; bold description and gross; filled or underlined header that repeats on each new page.
  - InvoicePaper: 3:1 flex columns, 9 px regular weight, always a filled header, and blank lines are shown.
- **VAT and totals**
  - render-paper: a VAT table with a header, side by side or stacked; totals at 55 % width with a 2 px bar and a 15 px grand total.
  - InvoicePaper: flex rows, 190 px wide, 1 px border, 11 px text.
- **Statement**
  - render-paper: placed before the payment strip, with a tint or box and an ink bar.
  - InvoicePaper: placed after the payment strip, plain 8 px.
- **Payment strip**
  - render-paper: caption above, cells at 1.4/1/1, values at 11 px.
  - InvoicePaper: always a tinted box.
- **Page**
  - render-paper: A4 with pagination and a continuation banner, the footer at the page bottom with "page n/m", and a draft watermark.
  - InvoicePaper: one growing sheet, the footer right after the content, no watermark.
- **Content**
  - render-paper: `alwaysPrintBuyerTaxNumber: true` and `sanitizePaperText`.
  - InvoicePaper: omits that option, so the toggle hides the buyer's tax number; shows raw text.
- **Regions**
  - render-paper: none.
  - InvoicePaper: regions add in-flow borders and a minimum height of 44/scale, and the ALAP tag and messages shift the layout.

The existing exact draft preview is also wrong: `parseDraftPreviewInvoice` drops `fulfillmentDate`, `language`, the line `comment`, and `modifiesInvoiceId` / `originalInvoiceId`.

## 2. Options considered

- **A. The real PDF in an iframe, with hotspots on top.** Rejected.
  - Viewer chrome, zoom and margins differ between browsers.
  - Iframe scroll can't be observed.
  - Every refresh is a new blob, which resets the scroll position.
  - Android Chrome and native apps can't embed a PDF.
  - It would only be reliable with `pdfjs-dist`, which is a new download and web-only.
- **B. A shared layout run on the client.** Rejected for risk and size: it needs a re-implemented line wrapper or fontkit on Hermes, and a rewrite of the renderer that issues legal documents.
- **C. A server-rendered PNG.** Rejected: resvg doesn't load on Vercel, and pdfium, poppler and canvas aren't available.
- **Chosen: a server display list.** The real renderer's run is observed on the server, and the client replays it.

## 3. Architecture

Data flow:

1. The composer sends `draftInvoice` to `POST /api/invoices/preview/layout`.
2. The server runs `parseDraftPreviewInvoice`.
3. Then `buildInvoicePdfContext(userId)`: the live Számlakép template, the company, the logo and any referenced number.
4. Then `generateInvoiceDisplayList(ctx)`: the same as `generateInvoicePdf(ctx)`, with a `DisplayListTap` attached.
5. The server returns JSON: `{ v: 1, pageSize: { w: 595.28, h: 841.89 }, pages: Op[][], regions: Region[], fonts: string[], logo?: { hash, dataUri } }`.
6. On the client, `usePaperLayout` feeds `PaperCanvas` (react-native-svg, one `<Svg viewBox>` per page), with a `RegionHotspot` overlay of absolute Pressables at `rect × k`. The hotspots open the existing editors.

Data types:

- An `Op` is one of:
  - `text {x, baseline, text, font, size, color, opacity, spacing, width}`: one per wrapped line, with x already aligned.
  - `rect {x, y, w, h, r, fill? | stroke?, lineWidth}`
  - `line {x1, y1, x2, y2, color, lineWidth}`
  - `image {x, y, w, h, key: "logo"}`
  - `group {transform, opacity, ops}`: used for the watermark.
- A `Region` is `{ id: RegionId | "itemsTable" | "totals", page, x, y, w, h }`, in points.

Rules:

- **Variants and appearance** come only through the server, from the same `getPdfTemplate` as the PDF. So layout, font style, logo mode/size/position, colour and toggles all apply, and legacy users see legacy. The client no longer reads `usePdfTemplate` in this view.
- **Text replay:** `<Text fontFamily={op.font} fontSize letterSpacing textLength={op.width} lengthAdjust="spacing">`. Each line's width then equals the PDF's, even if text shaping differs by a hair.
- **Fonts:**
  - `op.font` is the font name registered in pdfkit (`IHPaper-<style>-<role>`, `InvoHubSans[-Bold]`).
  - `lib/invoices/paper/paper-font-assets.ts` maps every name to a static `require()` of the same TTF under `assets/fonts/pdf/`.
  - `usePaperFonts(names)` loads only the names in the response through expo-font: `@font-face` on web, the native registry on iOS and Android.
  - The canvas renders once those fonts are loaded.
- **Scale:** k = (560 × scale) / 595.28 px per point, with the same `scale` meaning as today. Pages are stacked with a 12 px gap.
- **Regions are overlays** and never change the paper. Visual states follow the old spec §2.3:
  - an outline around the rect;
  - the "!" badge at its corner;
  - the message pill placed absolutely under the rect;
  - ALAP as a dotted underline plus a small pill.
- **Touch targets:** the pure function `hotspotHitSlop()` extends targets to at least 44 px on touch, with neighbouring targets splitting the gap.
- **Regions with no rect** (an empty line, a missing exchange rate, empty notes) use a fallback anchor, and always appear in the rail as well:
  - `line:*` → `itemsTable`
  - `exchangeRate` → `currency`
  - `notes` → the "+ Megjegyzés" chrome button below the paper, like `addLine`.

## 4. Files

### PR 1: server side, ships dark (except the preview fix)

- **Add `lib/invoices/paper/display-list.ts`:** the types and `createDisplayListTap(doc)`.
  - It wraps these pdfkit instance methods:
    - `_fragment` for text lines. The final x is computed the way pdfkit does for left, right and center alignment; baseline = y + ascender/1000 × size.
    - `rect`, `roundedRect`, `moveTo`, `lineTo`, `fill`, `stroke`, `lineWidth`, `fillColor`, `strokeColor`, `fillOpacity`, `save`, `restore`, `rotate`, `image`, `addPage`, `switchToPage`.
  - Any other drawing call goes into `unsupported[]`: `path`, `circle`, `ellipse`, `polygon`, `bezierCurveTo`, `clip`, `dash`, `link`, `underline`, `scale`, `translate`, `transform`, gradients.
  - It only observes; it never alters a call.
- **`lib/invoices/paper/render-paper.ts`:** `renderPaperPdf(ctx, { tap? })`. `drawDocument` gets a `mark(id, bounds)` hook (no-op by default), called at bounds it already computes for:
  - seller (the issuer group), docType, number and each meta cell;
  - buyer;
  - `line:<id>` for each row, per page;
  - the itemsTable header and totals;
  - the bankAccount and dueDate payment cells;
  - notes, per page segment;
  - the footer, per page.
- **`lib/invoices/document-content.ts`:** add a `key` to meta and payment cells, so they're no longer matched by label.
- **`lib/invoices/pdf-legacy.ts`:** the same `mark` calls, nothing else. `pdf-legacy.golden.test.ts` must stay green.
- **`lib/invoices/generate-pdf.ts`:** add `generateInvoiceDisplayList(ctx)`, using the same dispatcher with the tap attached.
- **`lib/invoices/draft-preview.ts`:** carry `fulfillmentDate`, `language`, the line `comment`, `modifiesInvoiceId` and `originalInvoiceId`, validated and length-capped.
- **Add `app/api/invoices/preview/layout+api.ts`:** `requireSession`, the same parse and context, a JSON response with `no-store`. It sends `logo.dataUri` only when the `knownLogoHash` in the request differs.
- **`package.json`:** pin `pdfkit` to exactly `0.19.1`, because the tap reads its internals.

### PR 2: client side

- **Add** `lib/invoices/paper/paper-font-assets.ts` and `lib/ui/use-paper-fonts.ts`.
- **Add `hooks/usePaperLayout.ts`,** modelled on `useInvoicePdfPreview`:
  - the key is `invoicePdfSourceKey`;
  - the first request runs at once, later ones are debounced 350 ms;
  - stale requests are aborted, and the last good list is kept;
  - 20 s timeout, with retry.
- **Add `components/invoices/paper/PaperCanvas.tsx`:** an exhaustive switch over the op kinds; the paper stays white in dark mode.
- **Add `components/invoices/composer/RegionHotspot.tsx`,** which replaces `PaperRegion.tsx`, plus `hotspotHitSlop` in `composer-view.ts`.
- **`ComposerPdfView.tsx`:**
  - replace `InvoicePaper` + `buildDocumentContent` with `usePaperLayout(draftInvoice)` + `PaperCanvas` + the overlay;
  - the refresh indicator reuses `invoices.preview.refreshing`;
  - popover anchoring uses `rect × k` instead of `measureInWindow`;
  - the zoom buttons stay.
- **Delete** `components/invoices/paper/InvoicePaper*.tsx` and `PaperRegion.tsx`.
- **i18n:** only `composer.pdf.updateFailed` (hu and en).

## 5. Performance and request rate

- **Requests:** one per settled edit. The debounce is 350 ms, at most one request is in flight, and identical payloads are skipped.
  - Typing in a popover gives at most about 2–3 requests a second.
  - For comparison, today's side preview sends one request every 700 ms.
- **Response size:** about 20–60 KB per page gzipped. The logo is sent once per hash.
- **Speed:** a warm render takes about 100–300 ms. A Vercel cold start takes 1–2 s, shown as "Frissítés…" over the last good paper.
- **SVG:** about 150–400 nodes per page, memoised per response.

## 6. Native

- The same component runs on iOS and Android through react-native-svg, so the PDF view works inline on native for the first time.
- Tapping a region opens the existing `Sheet`.
- Custom fonts in react-native-svg must be checked on the iOS simulator and an Android emulator; this is part of PR 2 acceptance.
- "Pontos PDF megnyitása" is unchanged.

## 7. Tests

- **`display-list.test.ts` (node):**
  - each wrapped method produces an op;
  - x is correct for left, right and center;
  - `switchToPage` footers;
  - the watermark group;
  - unsupported calls are recorded.
- **Parity, `display-list.parity.test.ts`.** This is the guarantee going forward.
  - The fixture matrix:
    - 4 layouts × 3 font styles;
    - logo none / monogram / own × left / right;
    - HUF, EUR, AAM, and storno with a reference;
    - 1 page, 3 pages of items, and long notes.
  - For each fixture:
    - (a) PDF bytes with the tap equal the bytes without it (with Date faked);
    - (b) against the independent oracle `__tests__/helpers/pdf-recorder.ts`: every recorded `doc.text` string equals the concatenation of that page's text ops, and every recorded shape has exactly one matching op (bounds ±0.01 pt, colour, paint);
    - (c) `unsupported` is empty, so a future renderer change that adds a new primitive fails until PaperCanvas supports it;
    - (d) every expected region has exactly one rect per page, inside the page, with no sibling overlap.
- **`PaperCanvas.test.tsx`:** a recorded fixture list maps to exactly one SVG element per op, with identical numbers (x, y, fontFamily, fontSize, fill, textLength). The op switch is exhaustive (a type test).
- **`paper-font-assets.test.ts`:** the keys equal every name `registerPaperFonts` / `registerDocumentFonts` can emit, and the files equal `PAPER_FONT_FILES`.
- **`draft-preview.test.ts`:** the new fields round-trip.
- **`__tests__/api/invoices/preview-layout.test.ts`:** 401, 400, the 200 response shape, and logo omission when the hash matches.
- **`usePaperLayout.test.tsx`:** immediate first request, debounce, abort, the last good list kept on error, timeout.
- **`ComposerPdfView.test.tsx`:**
  - a hotspot opens the editor;
  - fallback anchors work for an empty line and a missing rate;
  - region status never changes the canvas size;
  - a failed Kiállítás opens the first failing region.
- **E2E, web at 1440 and 375 px:**
  - a new invoice shows the canvas;
  - clicking the buyer opens the popover;
  - a typed name shows on the paper within 3 s;
  - on a phone, a tap opens the sheet with no horizontal scroll;
  - axe accessibility check.

## 8. Risks

- **pdfkit internals** (`_fragment`, `_font`): covered by the exact version pin and the parity test.
- **Sub-pixel glyph differences** between fontkit and CoreText, Skia or the browser: `textLength` forces each line's width, so the differences are invisible.
- **Latency:** about 0.5–1.2 s from edit to paper, up to about 2 s on a cold start. The owner must accept this trade: exactness over instant updates.
- **Legacy renderer:** touched only by no-op `mark` calls; the golden test guards it.
- **Screen readers:** the SVG text isn't exposed.
  - Region buttons carry "field: value — state".
  - The totals region becomes a non-interactive labelled element.
- **Offline:** no paper, as with today's preview; the last good list stays on screen.

## 9. Slices (one Sonnet builder)

1. **PR 1 `slice/paper-display-list`:** everything in §4 PR 1, tests (a)–(d), the draft-preview fix and the route test. No UI change except the preview fix. Not tax or NAV gated.
2. **PR 2 `slice/composer-real-paper`:** everything in §4 PR 2, the component, hook and E2E tests, the native check, and removing InvoicePaper.

**NAV/tax:** none. Issued PDFs stay byte-identical, guarded by the golden test and test (a). The preview fix only changes the unsaved preview.

**Follow-up (out of scope):** use PaperCanvas for the table view's side preview and the detail screen. That would also give native an inline preview there.
