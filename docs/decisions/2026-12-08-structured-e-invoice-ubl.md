# Structured e-invoice output: UBL 2.1 conforming to EN 16931

Status: proposed, **needs tax sign-off** (PR title `[NEEDS SIGN-OFF: tax]`).
Date: 2026-12-08

## Why

The owner's grant goal is an "automatizált feldolgozásra alkalmas e-számla"
(an e-invoice suitable for automated processing). A PDF does not meet that
wording.

- **EU definition.** Directive 2014/55/EU art. 2(1) defines an electronic
  invoice as one "issued, transmitted and received in a structured
  electronic format which allows for its automatic and electronic
  processing". The European standard for that structure is EN 16931-1
  (semantic model). The syntaxes listed for it are **UBL 2.1** and
  **UN/CEFACT CII D16B**.
  Sources: [EUR-Lex summary of 2014/55/EU](https://eur-lex.europa.eu/HU/legal-content/summary/electronic-invoicing-in-public-procurement.html),
  [EC eInvoicing in Hungary](https://ec.europa.eu/digital-building-blocks/sites/display/DIGITAL/eInvoicing+in+Hungary).
- **Hungarian law.** The Áfa tv. definition of an electronic invoice does
  not depend on format. Under the NAV guidance, a PDF sent by e-mail is an
  "elektronikus számla" (an electronic invoice). It needs the buyer's consent
  (Áfa tv. 175. §).
  Source: [NAV: Az elektronikus számla (2020-04-16)](https://nav.gov.hu/ado/afa/Az_elektronikus_szaml20200416).
  So a PDF is *legally* an e-invoice in Hungary, but it is not *structured*.
  It therefore does not meet the "automated processing" wording.
- **Public procurement (B2G).** Since 1 November 2019, Hungarian contracting
  authorities must accept EN 16931-compliant e-invoices (Kbt., amended by
  Act LXXXIII of 2018, transposing 2014/55/EU). Source: EC page above.
- **ViDA (Council Directive (EU) 2025/516).** It moves the VAT Directive's
  e-invoice definition to a structured format. EN 16931 becomes the default
  for intra-EU B2B from 2030. The PDF will stop counting as an e-invoice.
  Source: [PwC: ViDA e-invoicing models](https://www.pwc.ch/en/insights/tax/vida-e-invoicing-models.html).
- **The grant.** DIMOP Plusz-1.2.6/B-26 and C-26 list development goal
  21 "E-számla" / "Automatizált e-számlák küldése". It is settled as an
  online invoicing software subscription. **Annex 2 of the call ("2. számú
  melléklet") was not reachable from the build environment.** That annex
  defines the technical requirement of each goal. Annex 2 must be read
  before relying on this.
  Sources: [MKIK pályázói segédlet](https://vallalkozzdigitalisan.mkik.hu/dokumentum/DP126BC_palyazo_segedlet),
  [palyazateu.hu B-26 program excerpt](https://palyazateu.hu/wp-content/uploads/2026/03/kivonat_DIMOP-PLUSZ-1.2.6_B-26_program.pdf).

## Decision

Add an **OASIS UBL 2.1 Invoice / CreditNote** output. It declares
`CustomizationID urn:cen.eu:en16931:2017` and sits next to the PDF.

- `lib/invoices/e-invoice/ubl.ts` is a pure builder.
- `lib/invoices/e-invoice/generate.ts` loads the seller, the buyer snapshot
  and the referenced invoice.
- `GET /api/invoices/:id/e-invoice` serves the XML as a download. It returns
  422 with a `problems` list when the invoice cannot be an EN 16931 invoice.
- On the invoice detail screen, the "···" menu has a new item: "E-számla
  letöltése (XML)".

We chose UBL over CII because Peppol BIS Billing 3.0 is built on UBL. Most
EU readers accept UBL. The plain EN 16931 core is used, not Peppol BIS: the
Peppol rules need endpoint IDs and a buyer reference, and InvoHub does not
collect either.

### Relation to the NAV Online Számla XML

`lib/nav/invoice-xml.ts` builds the **NAV adatszolgáltatás**, the data
report to the tax authority (OSA 3.0 schema). The buyer cannot use it as an
invoice, and it is **not changed** by this work. The UBL file is the
document given to the buyer. Both are built from the same `Invoice`. The
UBL builder reuses only shared helpers: tax-number parsing, country codes,
unit parsing and HUF conversion. The NAV report's `invoiceAppearance` stays
`PAPER`. Whether it should become `ELECTRONIC` when a UBL file is sent is an
open question (Q6).

## Mapping (for sign-off)

| InvoHub | EN 16931 |
|---|---|
| invoice / advance / modify / storno | 380 / 386 / 384 Invoice / 381 CreditNote (amounts sign-flipped to positive) |
| draft, díjbekérő | refused (422 `notIssued`) |
| normal 5/18/27 % | S with rate; normal 0 % → Z |
| AAM, TAM | E, reason text (AAM default "Alanyi adómentes"). Both are merged into one E breakdown |
| FAD | AE + VATEX-EU-AE |
| KBAET, AHK | K + VATEX-EU-IC; deliver-to country = buyer country |
| ATK | O + VATEX-EU-O; no VAT identifiers at all (BR-O-2). Refused if mixed with other categories (BR-O-11) |
| seller adószám | BT-32 (tax registration) and BT-30 (legal registration) |
| seller VAT id (BT-31) | company EU VAT number; else `HU` + törzsszám only when S/Z/AE/K lines exist; never for an AAM-only or ATK invoice |
| buyer | BT-48 = EU VAT number or `HU` + törzsszám; BT-47 = full Hungarian adószám |
| fulfilment date | BT-72 ActualDeliveryDate (issue date if unset) |
| foreign currency | BT-6 TaxCurrencyCode HUF + BT-111 VAT total in HUF (per-line conversion, same as NAV); exchange rate as a note (EN 16931 has no field for it) |
| payment method | transfer 30 (1 if no bank account, BR-61), cash 10, card 48, other 1 |
| units | UN/ECE Rec 20 (db H87, óra HUR, nap DAY, hó MON, m² MTK, unknown C62) |

## Open questions for the tax reviewer

1. **Rounding.** Amounts have 2 decimals, and the VAT per category is
   `round2(taxable × rate)` (BR-CO-17). On a HUF invoice, the PDF prints
   whole forints. Should the XML round VAT to whole forints too? The NAV XML
   uses 2 decimals today.
2. **BT-31.** Is `HU` + törzsszám acceptable as the seller/buyer VAT
   identifier for a domestic VAT-registered party that has no separate
   community VAT number?
3. Is it right to merge **AAM + TAM** into one E breakdown, with the reasons
   joined?
4. **ATK** (out of scope) cannot be combined with other categories in
   EN 16931. Today the download is refused with a message. Is that
   acceptable?
5. Is a **helyesbítő as 384** (corrected invoice) with signed lines right,
   or should a net-negative correction be a 381 CreditNote?
6. Should `invoiceAppearance` in the NAV report change to `ELECTRONIC`
   when the buyer receives the UBL file? Not changed here.
7. Does the **grant Annex 2** name a specific syntax or channel (for
   example Peppol)? If it does, add the Peppol BIS 3.0 profile on top.

## Validation

- XSD: every golden sample in `lib/invoices/e-invoice/__samples__/` is
  validated against the official OASIS UBL 2.1 schema in the unit tests
  (xmllint; skipped, not faked, where xmllint is missing).
- EN 16931 business rules: `npm run validate:einvoice` runs the official
  CEN/TC 434 schematron (ConnectingEurope `validation-1.3.17`) through
  Saxon-JS. Result on 2026-12-08: 9 samples, **0 fatal, 0 warnings**. A
  deliberately broken sample is caught (BR-CO-16, BR-E-05/09/10).
