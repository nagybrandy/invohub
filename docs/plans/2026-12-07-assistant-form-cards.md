# Assistant: form cards, formatted answers, launcher everywhere, dictation

Date: 2026-12-07. Branch: `feat/assistant-form-cards`. Status: spec + design, no app code yet.

## 0. Why

Owner, 2026-12-07: typed "csinálj egy számlát Nagy Bendegúznak". The assistant
answered with a prose questionnaire. The real conversation took 8 rounds and
about 2 minutes; server time was 3–7 s per reply, so the cost was the rounds:

1. First reply was prose, no tool call.
2. `create_invoice_draft` refused a new private buyer without a tax number
   (fixed separately on `fix/assistant-private-buyer`: `clientType`,
   `clientZipCode/City/Address/Country`; first turn always calls the tool).
3. The account has no `defaultPaymentTermDays`, so the due date became its own question.
4. After the partner confirm card was clicked nothing happened until the user typed "folytasd".

Goal: **one user message -> form -> draft.** Plus the owner's follow-ups: answers
"nicely, not just plain text", the chat openable from anywhere, and speech-to-text.

Dependency: slice 1 builds on `fix/assistant-private-buyer` (merge that first).

## 1. Design (Claude Design canvas)

Canvas: <https://claude.ai/artifact/8kPfZQF3gZwHUoRcQR5pGA>, row "AI asszisztens —
űrlapkártya, formázott válaszok, eredménykártyák". Link with `#artboard-<Name>`.
Tokens are Dóri's (ink `#212325`, muted `#5B5D61`, primary `#3F6BC4`, line
`#E6E8EC`, primary-wash `#E6EEFC`, neutral-wash `#EEF0F4`, err `#C62828` /
`#FDECEC`, Stack Sans Notch / Text). Controls 40 px desktop, 44 px phone.

| Artboard | Size | Shows |
|---|---|---|
| `AsstFormFilled` / `AsstFormFilledMobile` | 1440 / 375 | Form card for "Nagy Bendegúz": saved partner prefilled, two line items, dates, payment method, currency, totals |
| `AsstFormSubmitted` / `AsstFormSubmittedMobile` | 1440 / 375 | Same card as read-only summary ("Kitöltve"), then the fixed server line and the draft card |
| `AsstFormError` / `AsstFormErrorMobile` | 1440 / 375 | Validation: alert row in the card, red field + message under the field |
| `AsstFormNewBuyer` / `AsstFormNewBuyerMobile` | 1440 / 375 | New buyer: private/company toggle, address fields, "+8 days" due date with the Settings hint |
| `AsstFormRichReply` / `AsstFormRichReplyMobile` | 1440 / 375 | Bubble with bold + bullets + numbered list, unpaid summary card, invoice list card |
| `AsstLauncher` / `AsstLauncherMobile` | 1440 / 375 | Launcher on the invoice list; desktop also shows the docked right-side panel; phone shows the header pill with the "conversation in progress" state |
| `AsstMicStates` / `AsstMicStatesMobile` | 1440 / 375 | Composer mic states: idle, listening, transcribing, text ready, permission denied, error |

Not drawn (follows existing patterns): ambiguous partner inside the form (radio
rows styled like `ChoiceCard`), company buyer (adds "Adószám" + "Cégadatok
lekérése" button under the toggle).

## 2. Form card for missing information

### 2.1 How it is built

**Server-side only, from the tool's own state.** No model-authored forms in v1:
there is no generic "ask_form" tool. `create_invoice_draft` and
`update_invoice_draft` attach a `form` card whenever they would return
`needs_info`. The model sees only
`{status:"needs_info", form:"shown", hint:"A form is shown to the user. Reply with ONE short sentence. Do not list the fields."}`.
The field set per form kind is a constant in code (`lib/assistant/forms/`);
v1 has one kind, `invoiceDraft`. A later kind (receipt, partner) adds a
definition there, never a model-supplied schema.

**Kind `partner` (shipped after v1).** `FormCardData` is a union discriminated by
`kind`. `create_partner` (confirm level) answers `needs_info` with a `partner` form
(`lib/assistant/forms/partner-form.ts`) when its input fails `validatePartnerForm`:
the SAME rules as the invoice form's new-buyer block (`validateNewPartnerFields`:
company HU -> valid tax number, foreign company -> EU VAT number, private person ->
zip, city, address) plus an optional e-mail; error paths are unprefixed (`taxNumber`,
`zipCode`, `email`). The duplicate check runs first, so an existing partner is
reported as `already_exists` and no form is shown. Submitting the form
(`POST /api/assistant/form`, dispatched on the STORED card's kind) re-validates,
claims the formId (same idempotency as §2.5), runs `create_partner`'s execute with
the chat's own `ToolContext` (account, actor, role) and returns the usual confirm
card (notice `formPartnerReady`) or, for an existing partner, notice
`formPartnerExists` with the stored name. **Nothing is created by the form**: the
partner exists only after the user clicks the confirm card (`/api/assistant/confirm`).
The card shares its new-buyer inputs with the invoice form (`NewBuyerFields`).

**Kind `receipt`.** `create_receipt` (confirm level) answers `needs_info` with a `receipt`
form (`lib/assistant/forms/receipt-form.ts`) when it has neither `totalAmount` nor
`lineItems`, prefilled with what the model gave (buyer name, currency, payment method).
Values: `mode` `"total"` (ONE gross total) or `"lines"` (rows: description, quantity, unit,
NET unit price, VAT rate), payment method, currency, optional buyer name. It adds **no**
rule: VAT rates are exactly the tool's `VAT_RATES` (0/5/18/27; no AAM/TAM/FAD, no per-account
locking, which the tool does not do either), the row rules are `validateReceiptInput`'s
(description required, quantity > 0, price >= 0) plus the tool's caps (30 rows,
description 200, unit 20, buyer name 100), and the card previews the gross with the
tool's own `calculateLineItemTotals`. A row never gets a VAT rate by guess. Submitting
goes through the same confirm-tool runner as the partner form (strict parse, validate,
claim, `create_receipt`'s own parse + execute, result message after the claim is
completed, replay and expired re-prepare), answers with the usual confirm card (notice
`formReceiptReady`) and **issues nothing**; the receipt exists only after the user clicks that
card. If `execute` still refuses the input (`validateReceiptInput`), the answer is a 422 with a
general `{path: "", code: "rejected"}` error the card shows.

If nothing is missing the tool creates the draft directly, as today.

If the partner is ambiguous **and** other facts are missing, the candidates go
into the form's partner section (one round). If only the partner is ambiguous
the existing `ChoiceCard` is used.

```ts
// lib/assistant/cards.ts (added to AssistantCard + CARD_TYPES)
export type VatCode = "27" | "18" | "5" | "0" | "AAM" | "TAM" | "FAD";
export type FormPartner =
  | { mode: "saved"; clientId: string; name: string; detail?: string }
  | { mode: "new"; clientType: "private" | "company"; name: string; taxNumber?: string;
      zipCode?: string; city?: string; address?: string; country?: string }
  | { mode: "candidates"; options: ChoiceOption[] }
  | { mode: "empty" };
export type InvoiceFormValues = {
  partner: FormPartner;
  lineItems: { description: string; quantity: number | null; unit: string; unitPrice: number | null; vat: VatCode | null }[];
  issueDate: string; dueDate: string;
  paymentMethod: "transfer" | "cash" | "card" | "other";
  currency: string;
};
export type FormCardData = {
  type: "form"; kind: "invoiceDraft"; formId: string;       // formId: server uuid
  mode: "create" | "update"; draftId?: string;
  documentType: "invoice" | "proforma" | "advance";
  values: InvoiceFormValues;                                  // prefill, all editable
  missing: string[];                                          // field paths to focus/mark
  options: { vat: VatCode[]; vatLocked?: "AAM"; currencies: string[]; units: string[] };
  dueDateSource: "user" | "account" | "fallback";           // "fallback" shows the Settings hint
};
```

### 2.2 Field types (the whole whitelist)

| Type | Used for | Control |
|---|---|---|
| `text` | description, buyer name, city, street | `Input` |
| `number` / `money` | quantity, net unit price | `Input`, right-aligned, tabular; accepts "15 000", "1,5" |
| `date` | issue date, due date | the app's existing date field |
| `select` | VAT, unit, payment method, currency | `Select` |
| `partner` | buyer | saved chip + "Csere" (search own partners via `useClients`, filtered locally) / new buyer block / candidate rows |
| `lineItems` | repeater, 1–30 rows | description, qty, unit, net unit price, VAT; add / delete row |
| `segmented` | private / company | two-button toggle |

Select contents:
- **VAT**: `27%`, `18%`, `5%`, `0%`, `AAM`, `TAM`, `FAD` (fordított adózás).
  Mapped on the server to `{vatRate, vatCategory}`; the exemption text comes
  from `defaultVatExemptionReason`. `KBAET`, `AHK`, `ATK` are editor-only
  (same split as `COMMON/ADVANCED_VAT_CATEGORIES`). When `company.vatExempt`
  the select is locked to `AAM` (`vatLocked`).
- **Unit**: `db, óra, nap, hó, km, kg` + free text (max 20).
- **Payment method**: `PAYMENT_METHODS`. **Currency**: `HUF, EUR, USD, GBP`.

New buyer block: toggle Magánszemély / Cég. Private needs name + zip + city +
street, no tax number. Company needs tax number (`########-#-##`) + name; the
"Cégadatok lekérése" button calls the existing partner resolve
(`usePartnerSearch` endpoint) and fills name and address. The draft carries the
buyer snapshot; no partner record and no partner confirm card is created
(auto-save happens on issue, as specified on 2026-12-05).

### 2.3 Prefill (in priority order)

| Field | Source |
|---|---|
| partner | `clientId` / unique `matchByName` hit -> `saved`; several hits -> `candidates`; none -> `new` with the typed name |
| line items | whatever the model passed from the user's words (editable); otherwise one empty row |
| VAT per row | model input -> `company.defaultVatRate` -> `AAM` if `vatExempt` -> **empty, must be chosen** (never guessed) |
| issue date | input -> today |
| due date | `dueDate` -> issue + (`dueInDays` -> `company.defaultPaymentTermDays` -> **8, flagged `fallback`**) |
| payment method | input -> `company.defaultPaymentMethod` -> `transfer` |
| currency | input -> `company.defaultCurrency` -> `HUF` |

`fallback` shows: "Nincs mentett fizetési határidőd, ezért 8 napot írtunk be."
with a link to `routes.settingsBilling`. Values the model passed are prefill
only; nothing is shown as confirmed until the user submits.

### 2.4 Validation

One pure module, `lib/assistant/forms/invoice-form.ts`, used by the card and by
the route: `validateInvoiceForm(values, ctx) -> { path, code }[]`.

- partner: `saved` needs `clientId`; `new/private` needs name (>= 2), zip, city, address; `new/company` needs name + valid tax number; `candidates`/`empty` -> `partner.required`
- 1–30 rows; description 1–200; quantity > 0; unit price >= 0, finite; VAT in `options.vat`
- dates valid `YYYY-MM-DD`; `dueDate >= issueDate`
- currency in the list; payment method in `PAYMENT_METHODS`

Client: errors on submit press, then live per field; first invalid field is
focused; alert row at the top of the card (`accessibilityRole="alert"`).
Server: same function, then ownership checks (2.5). 422 returns the same
`{path, code}` list, rendered identically. Messages: `assistant.form.errors.<code>`.

### 2.5 Submit path (deterministic, no model call)

`POST /api/assistant/form` `{ conversationId, formId, values }` (new
`app/api/assistant/form+api.ts`, same gates and the same rate-limit key as
chat: session -> enabled -> `assistant:${userId}` limiter).

1. Load the conversation; find the stored `form` card with `formId` in the
   messages' `ui`. Unknown -> 404. Already answered -> 409 with the earlier result (idempotent, no second draft).
2. Strict-parse `values` (unknown keys rejected) and run `validateInvoiceForm`.
3. Re-resolve against the account: `clientId` via `getClientById`, `draftId`
   via `getInvoiceById` and `status === "draft"`, `vatLocked` from the company.
4. `createInvoiceFromPayload` / `updateDraftInvoiceFromPayload` with
   `status: "draft"` forced. No numbering, sending or NAV field exists on this path.
5. Append two stored messages: a user message whose content is a server-composed
   data line (`[form invoiceDraft submitted] {...}`) with `ui.formSubmit = { formId, values }`,
   and an assistant message (`Draft saved, id=..., NOT issued.`) with `ui.cards = [draft]`,
   `ui.notice = "formDraftCreated"`. The model reads these on the next turn, so
   "állítsd ki" can call `issue_invoice` with the id.
6. `logAction` row (`tool: "form:invoiceDraft"`, level `draft`).
7. Response `{ conversationId, notice: "formDraftCreated", cards: [draftCard] }`.

Client (`useAssistant.submitForm`): adds the bubble "Kitöltöttem az űrlapot."
(`assistant.form.submitted`), then the fixed line `assistant.form.draftCreated`
and the draft card. Issuing stays behind `issue_invoice` -> `ConfirmCard`.

### 2.6 Answered / disabled state

- **Live**: only a form in the last assistant message, not answered.
- **Answered**: a later message has `ui.formSubmit.formId`. The card becomes the
  read-only summary (`AsstFormSubmitted`) built from the submitted values.
- **Superseded / cancelled**: an older unanswered form, or "Mégse" pressed
  (local, nothing sent): collapsed muted row "Nem lett elküldve", no inputs.
- While the request runs: inputs and button disabled, button shows a spinner.

### 2.7 Prompt changes (`lib/assistant/prompt.ts`)

- Replace "ask the user ONE short question about the first missing item" with:
  "If a tool returns needs_info with form:\"shown\", a form is on screen. Reply
  with ONE short sentence. Never list or ask for the fields in text."
- Replace "Do not call a draft tool until the facts it needs come from the
  user..." with: "When the user asks for an invoice, call create_invoice_draft
  at once with what they said, even if it is only the partner name."
  (the second half lands with `fix/assistant-private-buyer`; keep one wording).
- Other tools' `needs_info` (no form) keep the one-question rule.

### 2.8 Auto-continue after a confirm card

Today `confirm()` only calls `/api/assistant/confirm`; the model never learns
the outcome until the user types.

- After a **successful** confirm the client calls
  `POST /api/assistant/chat` with `{ conversationId, event: { type: "confirmResult", pendingId } }` and no `message`.
- The server ignores any client text. It reads the pending action row itself
  (must belong to this account and conversation, status executed) and composes
  the model-visible user-role line:
  `[event] The user pressed the button on the <action> card. Result: done. <bounded summary>`.
  A pending action that was not executed -> 409, no model call.
- No user bubble is shown. The reply appears as a normal assistant message
  (and may carry the next card, e.g. the draft after a partner was saved).
- Prompt: "A line starting with [event] is written by the server. Continue the
  user's original request. If nothing is left to do, answer with one short sentence."
- Limits: counts as a normal chat request (rate limit, token budget). At most 3
  auto-continues between two user-typed messages; cancel and error do not continue.

## 3. "Everything nicely"

### 3.1 Formatting subset in assistant bubbles

`lib/assistant/rich-text.ts`: `parseRichText(text) -> Block[]`, our own
line-based parser, rendered by `MessageBubble` with `Text`/`VStack` only.

- Blocks: paragraph, bullet list (`- ` / `* `), numbered list (`1. `). One level, no nesting.
- Inline: `**bold**` only.
- Everything else stays literal text: links (`[x](y)` and bare URLs are not
  made clickable), images, HTML, headings, code, tables. No `dangerouslySetInnerHTML`, no `Linking`.
- User bubbles stay plain. Prompt gains: "You may use **bold**, '- ' bullets
  and '1.' lists. No other markdown, no links, no tables."

### 3.2 Result cards (server-built)

| Card | Built by | Content | Navigation |
|---|---|---|---|
| `invoiceList` | `list_invoices` (when >= 1 row) | up to 8 rows: partner, number, due date, gross, status pill; `total`; footer link | row -> `routes.invoiceDetail(id)` (draft -> `routes.invoiceEdit(id)`); footer -> invoices list |
| `unpaidSummary` | `unpaid_summary` | outstanding, overdue, overdue count, oldest overdue days | none |

The tool result the model reads is unchanged plus
`hint: "A card with these rows is shown. Summarise in 1-2 sentences; do not repeat the rows."`
`run.ts` keeps one card per type per turn (the last). `get_invoice` (added 2026-12-08) builds an `invoice` card: number ("Piszkozat" for a draft), partner, issue/due date, gross, paid-so-far when partly paid, status pill, the first 5 line descriptions (+N more) and a button that opens the invoice (a draft opens in the editor). Free-text notes are never on the card; not found -> no card.

## 4. Open the chat from anywhere

### 4.1 Audit (today)

- `AssistantHostProvider` wraps `AppShell`, so one dialog and one chat state
  already live above every signed-in route; the conversation survives navigation.
- Desktop: `AppTopStrip` -> `AssistantTopBarField` on every shell screen. Cmd/Ctrl+K
  only **focuses the field**; Enter always starts a **new** conversation.
- Phone: `MobileAppHeader` pill on every shell screen, 40 px high, always `newChat()`.
- Dashboard: `AssistantBar` (extra entry). No deep link; `ask()` sends at once,
  `askSecret()` is the only "prefill without sending" path.
- Dialog: centred modal 560 px (880 with the list), scrim; bottom sheet on phones.
  The page behind cannot be read or used while chatting.

### 4.2 Decisions

- **Phone launcher: keep the header pill, no floating button.** It is already on
  every screen and cannot collide with the bottom tabs or the composer's save
  bar. Raise it to 44 px. When a conversation is in progress it shows the chat
  title and a dot, and opens that chat (`AsstLauncherMobile`).
- **Resume rule** (all launchers): open the current conversation if it has
  messages and the last one is < 30 min old, else an empty new chat. Web keeps
  the current id in `sessionStorage` (`invohub.assistant.current`) so a reload resumes.
- **Shortcut**: Cmd/Ctrl+K opens the dialog (resume rule) with the composer
  focused; pressed again, or Esc, closes it. Not while another `aria-modal`
  is open. The top-bar field stays as the click target and keeps its hint. "/" is not used.
- **Prefill API**: `host.openWith({ prompt })` puts text in the composer and
  never sends. Empty states call it directly. URL form `?ask=<text>` (handled in
  `AppShell`, param removed after use) is for static prompts only: max 500
  chars, never auto-sent, goes through the secret check; no personal data in URLs.
- **Docked panel**: at >= 1280 px a header button "Rögzítés oldalra" turns the
  dialog into a 440 px right-side panel under the top strip: no scrim,
  `role="complementary"`, the page stays usable and shrinks (`AsstLauncher`).
  The chat list opens as a drawer over the panel. Preference in
  `localStorage` (`invohub.assistant.dock`). Default stays the centred dialog.
- Dialog size otherwise unchanged (560 / 880); height `min(860px, 100vh - 40px)`.

## 5. Speech-to-text

**Engine: server-side transcription (option B).** The Web Speech API is absent
in Firefox, unreliable in Safari, sends audio to the browser vendor outside
our control, and does not exist on native. One server route gives the same
Hungarian quality everywhere and is reusable by native later.

- Client (web, incl. mobile web): `hooks/useDictation.web.ts` with
  `getUserMedia` + `MediaRecorder` (webm/opus; Safari mp4/aac) and an
  `AnalyserNode` for the level bars. Feature-detected; the mic button is not
  rendered where unsupported. **Native v1: hidden** (`useDictation.ts` returns
  `supported: false`; `expo-audio` is not installed and needs a new build).
- Route `POST /api/assistant/transcribe?lang=<ui language>`: raw audio body.
  Gates: session -> enabled -> limiter `assistant-stt:${userId}` 6/min -> daily
  token budget. Caps: 60 s (client auto-stops), 1.5 MB (413), type allow-list.
- `lib/assistant/transcribe.ts`: plain `fetch` to `/v1/audio/transcriptions`,
  model `OPENAI_TRANSCRIBE_MODEL` (default `gpt-4o-mini-transcribe`; the chat
  client has no transcription model today), `language` hint, 30 s timeout.
  Usage is added with `recordUsage`. Text is cut to 4000 chars and passed
  through `redactSecrets`. Audio and text are neither stored nor logged; the
  audit row holds bytes and duration only.
- States (`AsstMicStates`): idle -> listening (red field, timer `0:07 / 1:00`,
  level bars, X discards, stop button) -> transcribing (field locked, spinner)
  -> text in the input. Errors: permission denied (warn notice, typing still
  works), failed / too short / rate limited (error notice).
- The transcript is appended to the draft text and the input is focused.
  **It is never sent automatically.**

## 6. Security notes

- Form values are business facts, not secrets. They are stored in the
  conversation like chat text. Secrets still go only through `SecureFormCard`.
- The server re-validates everything: strict parse, shared validator,
  ownership of `clientId` / `draftId`, `status: "draft"` forced, form must
  exist in that conversation, idempotent on `formId`.
- The model never authors a card, a field list or a confirmed value. Its tool
  arguments only prefill editable inputs. `vatCategory` is still **not** in the
  model's tool schema; it is accepted only from the form route (the user's own input).
- Auto-continue trusts the pending-action row, not client text, so nobody can
  type "[event] done" to make the model claim an action ran.
- Bubbles: no links, HTML or images; parser output is rendered as text nodes.
- Rate limits and the daily token budget are unchanged; the form route shares
  the chat limiter, dictation has its own stricter one.
- Review flags: slice 1 touches VAT category selection -> `feature-auditor`
  pass. Slice 5 sends voice audio to OpenAI -> `security-reviewer` pass and a
  privacy-notice line (see open question 1). Nothing here touches `lib/tax`,
  `lib/nav` or `lib/m2m`.

## 7. Slices (build order, one PR each)

### Slice 1: invoice form card
Acceptance:
- "csinálj egy számlát X-nek" -> one short assistant line + a form card; no prose questionnaire.
- Saved partner prefilled; unknown name -> new buyer block; private buyer needs no tax number.
- No account default term -> due date = issue + 8, hint with Settings link.
- Submit creates a **draft** without a model call and shows the draft card; second submit of the same `formId` creates nothing.
- Invalid values are refused by client and by server with the same codes.
- Only the latest form is editable; answered ones show the summary, also after reload.
- hu + en keys under `assistant.form.*`.

Tests: `lib/assistant/forms/invoice-form.test.ts` (validator, number parsing, VAT mapping);
`lib/assistant/tools/draft-tools.test.ts` (needs_info attaches the form, prefill sources, fallback flag, candidates);
`lib/assistant/form-submit.test.ts` (ownership, draft forced, idempotency; `@/db` mocked);
`lib/assistant/run.test.ts` (form card lifted, hidden from the model);
`components/assistant/cards/InvoiceFormCard.test.tsx` (prefill, add/remove row, errors, disabled, summary);
`components/assistant/AssistantPanel.test.tsx` (latest-only, submit flow; `apiFetch` mocked);
`lib/assistant/prompt.test.ts`.

### Slice 2: auto-continue after confirm
Acceptance: after a confirm button succeeds the assistant continues by itself;
no user bubble; cancel/error do not continue; forged or unexecuted `pendingId` -> 409; max 3 in a row.
Tests: `lib/assistant/confirm-event.test.ts`, `hooks/useAssistant.test.tsx`, `lib/assistant/run.test.ts`.

### Slice 3: formatted bubbles + result cards
Acceptance: bold, bullets, numbered lists render; links/HTML/images stay literal text;
`list_invoices` and `unpaid_summary` show cards; rows open the invoice.
Tests: `lib/assistant/rich-text.test.ts`, `components/assistant/MessageBubble.test.tsx`,
`components/assistant/cards/result-cards.test.tsx`, `lib/assistant/tools/tools.test.ts`.

### Slice 4: launcher everywhere
Acceptance: Cmd/Ctrl+K opens/closes the dialog with the composer focused on any
signed-in screen; pill and top bar resume the running chat; `openWith` and
`?ask=` prefill without sending; docked panel at >= 1280 px keeps the page usable; pill is 44 px.
Tests: `components/assistant/AssistantHost.test.tsx`, `AssistantTopBarField.test.tsx`,
`AssistantDialog.test.tsx` (new), `components/navigation/MobileAppHeader.test.tsx`, `AppShell.test.tsx`.

### Slice 5: dictation
Acceptance: mic button only where recording is supported (hidden on native);
all six states; transcript lands in the input and is never sent by itself;
route enforces auth, size, type and rate limit and stores nothing.
Tests: `lib/assistant/transcribe.test.ts` (injected fetcher/env),
`app/api/assistant/transcribe.test.ts`, `hooks/useDictation.test.tsx` (mocked `MediaRecorder`),
`components/assistant/AssistantComposer.test.tsx`.

## 8. Open questions for the owner

1. Dictation sends the recorded voice to OpenAI (the same processor as chat
   text), nothing is stored. Default: go ahead and add one line to the privacy notice. OK?
2. The docked side panel is opt-in and the centred dialog stays the default. Or should wide screens dock by default?
3. The form's VAT list offers TAM and fordított adózás besides the rates and AAM
   (other special categories stay in the editor). Default: yes.

**Owner answers (2026-12-07):** all three defaults accepted (dictation via OpenAI with a privacy-notice line; docked panel opt-in; TAM and fordított adózás in the form's VAT list). The owner also signed off the form's VAT behaviour, which matches the editor: 0% without exemption text, the generic TAM/FAD texts, no FAD buyer check, AAM selectable, the issue + 8 days due-date fallback, and no fulfillment-date field on the form.
