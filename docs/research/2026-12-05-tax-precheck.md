// docs/research/2026-12-05-tax-precheck.md
# Tax / VAT / eNyugta pre-check, 2026-12-05 (DRAFT)

- **Status:** DRAFT research by the `tax-rules-researcher` agent. **Not tax advice. Nothing here is
  final.** Every row needs sign-off from a licensed Hungarian tax professional before it backs
  copy, an invoice rule, or a calculation.
- **Scope:** (1) statutory figures in 9 entries of the assistant's DigitalConto FAQ knowledge file
  `lib/assistant/knowledge/digitalconto-faq.json` (EN and HU texts are identical in substance);
  (2) the VAT rate / VAT-case list a Hungarian invoicing app should offer, plus OSS rates, compared
  with open PRs #134 and #135; (3) the NAV eNyugta (receipt data report) production endpoint.
- **Method:** primary texts only: njt.jog.gov.hu consolidated acts (time-state as served on
  2026-12-05), nav.gov.hu pages, NAV's GitHub specs (`nav-gov-hu/Online-Invoice`,
  `nav-gov-hu/eRECEIPT`), parlament.hu bill text, mnb.hu, and the European Commission's TEDB
  web service and Your Europe table. Secondary sites (adozona, PwC and others) were used only to
  find the primary text, and this is noted wherever one was the only lead.
- **Safety:** no NAV production endpoint was called. For the eNyugta production host only a DNS
  lookup was made. No HTTP request was sent.
- **No code edited.** The FAQ file, `lib/invoices/vat.ts` and `lib/nav-receipt/` are unchanged.

## Summary table

| Area | Result |
|------|--------|
| Task 1: FAQ figures checked | 33 rows: **OK 23**, **OK\* 6** (value right, wording incomplete or over-general), **WRONG 1**, **UNVERIFIABLE 3** |
| Task 1: year-bound figures that go stale on **2027-01-01** | KATA 50,000 Ft (becomes 100,000 / 50,000 Ft under the new act), 45% cost ratio (becomes 50%), AAM 20M (becomes 22M), MKIK (abolished from 2027), minimum-wage-derived figures (2027 minimum wage: UNVERIFIED, not found) |
| Task 2: Hungarian rates | 27 / 18 / 5% (Áfa tv. 82. § (1)–(3)) plus a **0% rate** for Annex 3/B goods (82. § (4)). NAV OSA accepts `vatPercentage` 0 only for fulfilment on or after 2024-01-01 |
| Task 2: NAV case codes | vatExemption: AAM, TAM, KBAET, KBAUK, EAM, NAM (+UNKNOWN). vatOutOfScope: ATK, EUFAD37, EUFADE, EUE, HO (+UNKNOWN). vatDomesticReverseCharge (142. §). marginSchemeIndicator: TRAVEL_AGENCY, SECOND_HAND, ARTWORK, ANTIQUES. Also vatAmountMismatch, noVatCharge |
| Task 2: PR #134 | Mapping correct (AHK is not a vatExemption case; KBAET/KBAUK/EUFAD37/FAD right). Wrong validation number cited for KBAET (#67, not #69). Missing **HO** (services to non-EU clients, a common expat case), EAM, NAM, EUFADE, EUE and margin schemes. No KBAUK buyer-status or vehicle-data guard |
| Task 2: PR #135 | OSS table matches EC *Your Europe* (checked 13/07/2026) but **misses AT 4.9% (food, from 2026-07-01)** and **EE 13% (accommodation)**, both in TEDB. Still carries the **old KBAET text** that #134 corrects (conflicting edit to `vat.ts`) |
| Task 3: eNyugta production | Host **published by NAV**: `https://receipt-if.enyugta.nav.gov.hu/v1` (spec v1.3 §4.2, 2026-08-31; first listed in v1.2, 2026-08-25). Reporting obligation live since **2026-09-01**; NAV fines from **2027-01-01**. No vendor certification. The taxpayer needs a technical user in UAM (`uam.nav.gov.hu`), and the software name must be registered via `/issuing-software/create` |

Status legend: **OK** = matches the primary source. **OK\*** = value matches, but the statement
over-generalises or omits a material condition (rewording suggested). **WRONG** = contradicts the
primary source. **UNVERIFIABLE** = no official primary source found.

---

## 1. AI assistant FAQ statutory amounts (9 entries)

File: `lib/assistant/knowledge/digitalconto-faq.json` (fetched 2026-12-05, source modified
2026-09-22). IDs are `faq-<section>--<slug>`. EN and HU answers carry the same figures.

### 1.1 `when-is-kata`

| # | Current text | Correct 2026 value | Source (official) | Status | Suggested wording |
|---|---|---|---|---|---|
| 1 | "restricted to full-time sole entrepreneurs" | Only a *főfoglalkozású* EV can be a kisadózó | Katv. (2022. évi XIII. tv.) 2. § 2. pont, 3. §, https://njt.jog.gov.hu/jogszabaly/2022-13-00-00 | OK | (keep) |
| 2 | "The moment you invoice a company — Hungarian or foreign — KATA is no longer available." | KATA status ends **the day before** revenue is received from an *Art. kifizető* (incl. foreign payers; **another EV is also a kifizető**). Taxi service (TESZOR 49.32.11) is excepted | Katv. 5. § (1) g) | OK\* | "KATA ends the day before you receive money from any business payer (a company, another sole trader or any other organisation, Hungarian or foreign), so it only suits people who sell exclusively to private individuals." |
| 3 | "The flat rate is 50,000 HUF per month." | 50,000 Ft/month in 2026. Revenue cap 18M Ft/year, with 40% különadó above it | Katv. 7. § (1), (4), (5) | OK (2026 only) | Add: "(2026). From 1 January 2027 a new KATA act applies: 100,000 Ft/month full-time, 50,000 Ft/month part-time, 22M Ft cap, payers allowed with a 15% supplementary tax. New elections under the old act were closed after 30 Nov 2026." Sources: 2026. évi LXXVI. tv. https://njt.jog.gov.hu/jogszabaly/2026-76-00-00 (§ 14: operative parts in force 2027-01-01); Katv. 15/A. §; NAV new-KATA guide (2026-11-30) https://nav.gov.hu/fooldal-elemei/fooldali-csempek/uj-kata/tajekozato/tajekoztato. **The 2027 amounts come from the NAV page. The act's §§ 6–8 were not rendered in the njt time-state, so read them in the Magyar Közlöny 2026/183 text before relying on them.** |

### 1.2 `how-atalanyado-works`

| # | Current text | Correct 2026 value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 4 | 45% general ratio | 45% (was 40% until 2025; **50% from 2027**) | Szja tv. 53. § (1) a), https://njt.jog.gov.hu/jogszabaly/1995-117-00-00 (amended by 2025. évi LXXXIV. tv. 3. § a) per NAV); NAV https://nav.gov.hu/szja/ujdonsagok-tudnivalok/Kedvezo_valtozasok_az_atalanyadozasban | OK | Prefix "In 2026:" and add "(50% from 2027)". |
| 5 | 80%: certain listed activities | 80% if **all** revenue in the year comes from the 53. § (2) list (e.g. agriculture, construction ÖVTJ'24 41–42, catering 56, driving instruction) | Szja tv. 53. § (1) b), (2) | OK | "...if all of your revenue comes from the activities listed in the law" |
| 6 | 90%: exclusively retail | 90% for retail-only EVs (plus optional postal-agency work) | Szja tv. 53. § (1) c) | OK | (keep) |
| 7 | Ceiling 38,736,000 (45%/80%) | 10 × annual minimum wage = 10 × 12 × 322,800 = 38,736,000 | Szja tv. 52. § (1) a); "éves minimálbér" = 12 × the minimum wage valid on 1 January (Szja tv. 3. § 84.) | OK | (keep) |
| 8 | Ceiling 193,680,000 (90%) | 50 × annual minimum wage = 193,680,000 | Szja tv. 52. § (1) b) | OK | (keep) |
| 9 | Tax-free allowance 1,936,800/yr | ½ × annual minimum wage = 1,936,800 (**SZJA only**) | NAV page above; Szja tv. 47. § (4a) (advance-payment rule). The exemption section itself was **not pinpointed** in the njt text (TODO(source)) | OK | "...1,936,800 Ft per year is free of personal income tax (not of contributions)." |
| 10 | ~3,521,455 HUF SZJA-free revenue | 1,936,800 / 0.55 = 3,521,455 (rounded). NAV states the same figure | NAV page above | OK | (keep, add "in 2026") |

### 1.3 `what-will-i-owe`

| # | Current text | Correct 2026 value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 11 | 15% SZJA | 15% | Szja tv. 8. § (1) | OK | (keep) |
| 12 | 18.5% TBJ | 18.5% TB-járulék | Tbj. (2019. évi CXXII.) 25. § (1), https://njt.jog.gov.hu/jogszabaly/2019-122-00-00 | OK | (keep; "TB-járulék") |
| 13 | 13% SZOCHO | 13% | Szocho tv. (2018. évi LII.) 2. § (1), https://njt.jog.gov.hu/jogszabaly/2018-52-00-00 | OK | (keep) |
| 14 | Minimum 101,682/month (SZOCHO 41,964 + TB 59,718) on a 322,800 base | Correct **only if the main activity does not require at least secondary qualification**. Otherwise the base is the guaranteed wage minimum of 373,200: TB 69,042 + SZOCHO 48,516 = **117,558**. The szocho base was cut from 112.5% to **100%** from 2026-01-01 | Tbj. 4. § 14.2 (garantált bérminimum rule for EVs); Szocho tv. 8. § (3) and 34. § (11); NAV (2025-12-23) https://nav.gov.hu/ado/szocialis_hozzajarulasi_ado/Csokken_a_szocialis_hozzajarulasi_ado_alapja_es_valtozik_az_egyeni_vallalkozok_bevallasi_gyakorisaga | OK\* | "...at least 101,682 Ft per month (on the 322,800 Ft minimum wage), or 117,558 Ft if your main activity requires at least a secondary-level qualification (guaranteed wage minimum, 373,200 Ft)." |
| 14b | "As a full-time sole proprietor you **also** pay a mandatory monthly minimum..." (reads as additional to the % contributions) | The minimum is a **floor, not an add-on**. The monthly TB/szocho base is the SZJA-taxable átalány income for the quarter so far, averaged per month, **but at least** the minimum wage (or guaranteed wage minimum). Declared and paid quarterly by the 12th of the month after the quarter | Tbj. 40. § (2); Szocho tv. 6. § (2), 19. § (2); NAV page above | **WRONG** (mechanics) | "TB and SZOCHO are charged on your taxable income, but as a full-time sole proprietor never on less than the minimum wage (or the guaranteed wage minimum) per month, so you owe at least 101,682 Ft (or 117,558 Ft) a month even with no revenue. They are declared and paid quarterly." |

### 1.4 `what-is-hipa`

| # | Current text | Correct 2026 value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 15 | "The rate is 2% of revenue (with adjustments)" | **Up to** 2% (statutory maximum). Each municipality sets its own rate. The base is adjusted net revenue, not revenue | Htv. (1990. évi C.) 40. § (1) c), https://njt.jog.gov.hu/jogszabaly/1990-100-00-00 | OK\* | "Up to 2% (your municipality sets the exact rate) of your adjusted net revenue..." |
| 16 | Simplified bracket: under 12M → 50,000 | The law fixes the **tax base**: 2.5M Ft if revenue is **≤ 12M**. Tax = 2.5M × municipal rate, which is **50,000 Ft only at the 2% maximum**. It applies **per municipality** (seat and each premises). Eligibility: revenue ≤ 25M (≤ 120M for retail-only átalányadózó) | Htv. 39/A. § (1)–(2) a) | OK\* | "...the law fixes your tax base at 2.5M Ft (revenue up to 12M Ft), 6M Ft (12–18M) or 8.5M Ft (18–25M). At the common 2% rate that is 50,000 / 120,000 / 170,000 Ft per municipality where you have a seat or premises." |
| 17 | Next bracket 120,000 | Base 6M Ft for revenue > 12M and ≤ 18M, so 120,000 Ft at 2%. **Third band missing:** 8.5M base (18–25M), so 170,000 Ft at 2% | Htv. 39/A. § (2) b)–c) | OK\* | (see #16) |

### 1.5 `what-is-mkik`

| # | Current text | Correct value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 18 | 5,000 HUF annual contribution | 5,000 Ft/year, due by **31 March** of the year | Gktv. (1999. évi CXXI.) 34/A. § (2)–(3), https://njt.jog.gov.hu/jogszabaly/1999-121-00-00 (still in force in the 2026-12-05 time-state) | OK | (keep) |
| 19 | "has been abolished. You no longer need to pay it" | Government bill **T/938** repeals the "Kamarai hozzájárulás" subtitle **with effect from 2027-01-01**. Adoption by Parliament is reported (190 votes) by MTI/adozona, but **the promulgated act was not found on njt**. The **2026 contribution was still owed** (due 2026-03-31) | Bill: https://www.parlament.hu/irom43/00938/00938.pdf (§ 1, § 2: "2027. január 1-jén lép hatályba") | **UNVERIFIABLE** (and wrong for 2026) | "From 2027 the mandatory 5,000 Ft chamber contribution no longer applies (the 2026 contribution was still due by 31 March 2026)." TODO(source): add the act number and Magyar Közlöny issue once promulgated. |

### 1.6 `permit-income-threshold`

| # | Current text | Correct value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 20 | "commonly used threshold is 24× the minimum wage" | **No official source found** for a 24× minimum-wage income test for residence permits. Searched: OIF / kormany.hu / njt (Btátv. 2023. évi XC. and implementing decrees). Note: 24× minimum wage is the **szocho cap** (Szocho tv. 2. § (2)), which may be the origin of the figure | n/a | **UNVERIFIABLE** | "There is no single statutory income figure. The immigration authority (OIF) assesses your means case by case. Confirm with OIF or an immigration lawyer." Or remove. |
| 21 | 7,747,200 HUF (2026) | 24 × 322,800 = 7,747,200 (arithmetic only) | 426/2025. Korm. r. 2. § (1) | OK (arithmetic) | Keep only if #20 is sourced. |
| 22 | ≈14,085,818 revenue at 45% | 7,747,200 / 0.55 = 14,085,818 (arithmetic, 2026 ratio only) | Szja tv. 53. § (1) a) | OK (arithmetic) | As #21. |
| 23 | "KATA-style 60% income assumption: ≈12,912,000" | No 60% "income assumption" found in Katv. 12,912,000 = 7,747,200 / 0.6, which is the **2025** 40% cost ratio. Likely stale | Katv. text (njt) searched | **UNVERIFIABLE** | Remove. |

### 1.7 `minimum-wage-2026`

| # | Current text | Correct 2026 value | Source | Status |
|---|---|---|---|---|
| 24 | 322,800 HUF/month | 322,800 Ft from 2026-01-01 | 426/2025. (XII. 23.) Korm. r. 2. § (1), https://njt.jog.gov.hu/jogszabaly/2025-426-20-22 | OK |
| 25 | Guaranteed wage minimum 373,200 | 373,200 Ft from 2026-01-01 | same, 2. § (2) | OK |

2027 minimum wage: **not found**. TODO(source): check Magyar Közlöny for the 2027 decree before
2027-01-01. Every figure in rows 7–10, 14, 21, 22 and 28 derives from it.

### 1.8 `dividend-tax`

| # | Current text | Correct 2026 value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 26 | 15% SZJA | 15% | Szja tv. 8. § (1) (dividend: 66. §) | OK | (keep) |
| 27 | 13% SZOCHO | 13% | Szocho tv. 2. § (1) | OK | (keep) |
| 28 | SZOCHO capped at 1,007,136 HUF/yr (24× min wage) across all relevant income | The cap is on **income**: szocho is due only until the person's combined § 1 (1)–(3) and § 1 (5) a)–e) income (wages, EV income, dividends, capital gains and more) reaches 24 × minimum wage = **7,747,200 Ft**. Then 13% × 7,747,200 = 1,007,136 is the maximum only if there is no other income. Interest income (§ 1 (5) f)–g)) is outside the cap | Szocho tv. 2. § (2) ("adófizetési felső határ") | OK\* | "SZOCHO stops once your total year-to-date income from wages, business and capital (dividends etc.) reaches 24× the monthly minimum wage (7,747,200 Ft in 2026). If you have no other income, the most SZOCHO on dividends is 1,007,136 Ft." |

### 1.9 `key-figures-table`

Rows that repeat earlier entries take the same status: minimum wage (#24), guaranteed wage minimum
(#25), 101,682 / 59,718 / 41,964 (#14, OK\*), tax-free allowance (#9), SZJA-free revenue (#10),
ceilings (#7, #8), KATA 50,000 (#3), HIPA (#15, OK\*), SZOCHO cap (#28, OK\*) and permit
threshold (#20–21, UNVERIFIABLE). New figures:

| # | Current text | Correct 2026 value | Source | Status | Suggested wording |
|---|---|---|---|---|---|
| 29 | AAM threshold 20,000,000 | 20,000,000 Ft (22M in 2027, 24M in 2028) | Áfa tv. 188. § (2), https://njt.jog.gov.hu/jogszabaly/2007-127-00-00; NAV https://nav.gov.hu/sajtoszoba/hirek/Igy_adozunk_jovore (2025-12-22) | OK | "...20M Ft (2026); 22M Ft from 2027" |
| 30 | Standard VAT 27% | 27% | Áfa tv. 82. § (1) | OK | (keep) |
| 31 | Late payment interest: base rate + 5 pp (currently 10.5%) | Art. 209. § (1): base rate + 5 pp, /365 per day. MNB base rate **5.50%** (held at 17 Nov 2026 meeting, effective 18 Nov), so **10.5%** | Art. (2017. évi CL.) 209. § (1), https://njt.jog.gov.hu/jogszabaly/2017-150-00-00; MNB https://www.mnb.hu/en/monetary-policy/the-monetary-council/press-releases/2026/press-release-on-the-monetary-council-meeting-of-17-november-2026 (direct fetch timed out; value read from mnb.hu search index, so re-check) | OK | Relabel: "Late payment surcharge on **tax** debts (késedelmi pótlék)". This is not B2B commercial late interest under Ptk. 6:155 (base + 8 pp, not checked here). |
| 32 | Annual leave 20 days base, up to 30 with age | 20 working days + age-based extra of 1–10 days (from age 25 to 45) | Mt. (2012. évi I.) 116. §, 117. § (1), https://njt.jog.gov.hu/jogszabaly/2012-1-00-00 | OK | "(for employees)" |

**Task 1 tally:** 33 rows. OK 23, OK\* 6 (#2, #14, #15, #16, #17, #28), WRONG 1 (#14b),
UNVERIFIABLE 3 (#19, #20, #23). The FAQ file was **not edited**.

---

## 2. VAT rates and VAT keys for a Hungarian invoicing app

### 2.1 Domestic rates (Áfa tv. 82. §, njt time-state 2026-12-05)

| Rate | Basis | NAV OSA `vatPercentage` | Note |
|---|---|---|---|
| 27% | 82. § (1) | 0.27 | general rate |
| 18% | 82. § (3) + 3/A. számú melléklet | 0.18 | |
| 5% | 82. § (2) + 3. számú melléklet; 82. § (5) art import | 0.05 | |
| **0%** | 82. § (4) + **3/B. számú melléklet** (inserted by 2023. évi LIX. tv.; rows 2–3 added by 2026. évi XL. tv.) | 0 (accepted only for fulfilment on or after 2024-01-01, spec validation #14) | Valid only for the goods listed in Annex 3/B. **TODO(source):** the annex table did not render in the njt text, so list its contents before offering 0% as a "normal" rate. A 0% `normal` line is otherwise a misuse. Exempt or out-of-scope lines must use a case code (2.2), not 0%. |

NAV spec v3.0 (2026-02-12) validation #14 also accepts 0.07 / 0.12 (historic) and, for
MODIFY/STORNO or pre-2013 fulfilment only, 0.20 / 0.25. Simplified invoices (`vatContent`): 0.2126, 0.1525,
0.0476, and 0 (2024-01-01+). Áfa tv. 83. § gives 21.26 / 15.25 / 4.76 / 0%.

### 2.2 NAV Online Számla 3.0 VAT treatment: authoritative list

Sources: `invoiceData.xsd` `VatRateType` choice
(https://github.com/nav-gov-hu/Online-Invoice/blob/master/src/schemas/nav/gov/hu/OSA/invoiceData.xsd),
the case-code value set and Áfa tv. mapping table in the HU interface specification v3.0
(2026-02-12) pp. 120–124, and business validations #31–#34 and #67–#72 (pp. 182–189):
https://github.com/nav-gov-hu/Online-Invoice/tree/master/docs/API%20docs/hu.
**The XSD leaves `case` as free text (SimpleText50). Allowed values are enforced by business
validation only, so the spec text above is the authority.** Invoice wording is from Áfa tv. 169. §.

| OSA element / case | Meaning (NAV) | Áfa tv. basis (NAV mapping table) | Required invoice wording (Áfa tv. 169. §) | Buyer constraint (NAV validation) | EV relevance |
|---|---|---|---|---|---|
| `vatExemption` **AAM** | alanyi adómentes | XIII. fejezet (187–196. §); threshold 188. § (2) | m): reference to the law/Directive **or any other clear indication** of exemption | – | **high** |
| `vatExemption` **TAM** | tárgyi adómentes (public-interest/special activities) | 85. §, 86. § | m): as above (a specific §, e.g. 85. § (1) x), is advisable) | – | medium (education, health) |
| `vatExemption` **KBAET** | adómentes Közösségen belüli termékértékesítés, **új közlekedési eszköz nélkül** | 89. § | m) + d) db): **buyer's community VAT number on the invoice** | #67 ERROR: customerVatStatus must be **OTHER** | medium (EU B2B goods) |
| `vatExemption` **KBAUK** | adómentes Közösségen belüli **új közlekedési eszköz** értékesítés | 89. § (2) | m) + o): new-vehicle data per 259. § 25. | #68 ERROR: customerVatStatus **PRIVATE_PERSON or OTHER** (not DOMESTIC) | very low |
| `vatExemption` **EAM** | export of goods to a third country | 98–109. § | m) | – | medium (non-EU goods sales) |
| `vatExemption` **NAM** | other international-transaction exemptions | 93–95. §, 110–118. § | m) | – | low |
| `vatExemption` UNKNOWN | only for MODIFY/STORNO with no master or master < v3.0 | – | – | #31/#32 | never for new invoices |
| `vatOutOfScope` **ATK** | outside the material scope of VAT (e.g. damages, public authority, donations) | 2–3. § | none fixed. An invoice is not required for an ATK-only transaction | – | low |
| `vatOutOfScope` **EUFAD37** | supply in another member state under **37. § (1)** (B2B general rule service), reverse-charged | 37. § (1) | n): "**fordított adózás**". NAV table: buyer's community VAT number mandatory; goes on the recapitulative statement (összesítő nyilatkozat) | #69 ERROR: customerVatStatus **OTHER** | **high** (EU B2B services) |
| `vatOutOfScope` **EUFADE** | supply in another member state, reverse-charged, place of supply **not** under 37. § (e.g. installed goods) | – | n): "fordított adózás" | #70 ERROR: customerVatStatus **OTHER** | low |
| `vatOutOfScope` **EUE** | supply in another member state, **not** reverse-charged | – | – (foreign rules may apply) | – | low to medium (see OSS note) |
| `vatOutOfScope` **HO** | place of supply **outside the EU** (e.g. services to a third-country business) | – (place of supply under 37. § (1)) | none fixed in 169. §. Suggest "Áfa tv. hatályán kívül – teljesítés helye harmadik ország" (wording UNVERIFIED) | – | **high for expats** (US/UK/CH clients) |
| `vatOutOfScope` UNKNOWN | as above | – | – | #33/#34 | never |
| `vatDomesticReverseCharge` = true | domestic reverse charge | **142. §** | n): "**fordított adózás**" | buyer must be a domestic VAT payer | medium (construction, 142. § (1) b)) |
| `marginSchemeIndicator` TRAVEL_AGENCY | travel agencies | XV. fejezet | p): "**különbözet szerinti szabályozás – utazási irodák**" | – | low |
| `marginSchemeIndicator` SECOND_HAND / ARTWORK / ANTIQUES | used goods / works of art / collectors' items and antiques | XVI. fejezet | q): "**különbözet szerinti szabályozás – használt cikkek**" / "**– műalkotások**" / "**– gyűjteménydarabok és régiségek**" (the njt consolidated text renders the last word as "régisek", which looks like a consolidation typo; confirm against Magyar Közlöny) | – | low (used goods resellers) |
| `vatAmountMismatch` REFUNDABLE_VAT / NONREFUNDABLE_VAT (+ rate) | VAT charged on deemed supplies under 11. § / 14. § | 11. §, 14. § | – | – | very low |
| `noVatCharge` = true | no VAT charged under 17. § | 17. § | – | – | very low |

Other mandatory wordings in 169. § that are not VAT keys: h) "**pénzforgalmi elszámolás**"
(cash accounting, XIII/A. fejezet) and l) "**önszámlázás**" (self-billing).

**OSS (B2C distance sales or e-services) to NAV mapping: UNVERIFIED.** The spec has no
OSS-specific guidance. By definition, EUE ("supplied in another member state, not
reverse-charged") is the closest case. A tax professional or a NAV query must confirm this before
OSS invoices are reported.

### 2.3 OSS: EU member-state rates (2026)

Two official EC sources were compared:
(a) *Your Europe* table, "last checked 13/07/2026":
https://europa.eu/youreurope/business/taxation/vat/vat-rules-rates/index_en.htm
(b) **TEDB** (Taxes in Europe Database, data supplied by member states), queried through the EC SOAP
service `https://ec.europa.eu/taxation_customs/tedb/ws/` (`retrieveVatRates`,
`situationOn=2026-12-05`, all 27 states). Latest TEDB situation dates are 2026-07-01 (CY, EL and
PT 2026-01-01). Regional, temporary (Art. 105a) and exempt (0) entries are excluded below and
listed in the notes. A query for `situationOn=2027-01-01` returned an empty response, so 2027
changes are **not available**. Re-check in early January 2027.

| MS | Standard | Reduced | Super-reduced | Parking | TEDB vs Your Europe |
|---|---|---|---|---|---|
| AT | 20 | 10, 13 | **4.9** (foodstuffs, from 2026-07-01, TEDB) | 13 (YE only) | **TEDB adds 4.9**. TEDB does not type 13 as parking |
| BE | 21 | 6, 12 | – | 12 | same |
| BG | 20 | 9 | – | – | same |
| CY | 19 | 5, 9 | 3 | – | same |
| CZ | 21 | 12 | – | – | same (YE's "0" = exemptions) |
| DE | 19 | 7 | – | – | same |
| DK | 25 | – | – | – | same (YE "0" = exemptions) |
| EE | 24 | 9, **13** | – | – | **TEDB adds 13** (accommodation) |
| EL | 24 | 6, 13 | 4 | 13 (TEDB: agricultural equipment) | TEDB parking 13 not in YE. 17 = Aegean islands (regional) |
| ES | 21 | 10 | 4 | – | same (TEDB "7" = Canary Islands, outside EU VAT territory) |
| FI | 25.5 | 10, 13.5 | – | – | same |
| FR | 20 | 5.5, 10 | 2.1 | – | same (TEDB 0.9/1.05/8.5/13 = Corsica/DOM, regional) |
| HR | 25 | 5, 13 | – | – | same |
| HU | 27 | 5, 18 | – | – | same (0% Annex 3/B is in TEDB as "exempted 0") |
| IE | 23 | 9, 13.5 | – | – | same |
| IT | 22 | 5, 10 | 4 | – | same |
| LT | 21 | 5, 12 | – | – | same |
| LU | 17 | 8 | 3 | 14 | same (TEDB 8 "super-reduced" = temporary LPG, Art. 105a) |
| LV | 21 | 5, 12 | – | – | same |
| MT | 18 | 5, 7 | – | 12 | same |
| NL | 21 | 9 | – | – | same |
| PL | 23 | 5, 8 | – | – | same (TEDB 8 "super-reduced" = temporary beauty services, Art. 105a) |
| PT | 23 | 6, 13 | – | 13 | same (16 = Azores, 22 = Madeira, regional; 6 "super-reduced" = temporary newsprint) |
| RO | 21 | 11 | – | – | same |
| SE | 25 | 6, 12 | – | – | same (6 now also covers foodstuffs per TEDB) |
| SI | 22 | 5, 9.5 | – | – | same |
| SK | 23 | 5, 19 | – | – | same |

OSS threshold: EUR 10,000 per year, all other member states combined. Áfa tv. 49/A. § (1) c)
(njt, confirmed), matching PR #135.

### 2.4 Differences vs PR #134 and PR #135

**PR #134 (`fix/nav-vat-exemption-codes`): agrees with the findings on**
- AHK is **not** a valid `vatExemption` case. In the XSD it is only a `ProductCodeCategoryType`
  value (excise e-TKO reference). Keeping it as legacy and refusing to submit it is correct.
- KBAET = intra-EU supply of goods **without** a new means of transport. KBAUK = **new** means of
  transport. The PR's corrected texts match NAV's meanings.
- EUFAD37 goes under `vatOutOfScope`, FAD goes to `vatDomesticReverseCharge` (142. § only), and
  ATK goes under `vatOutOfScope`. All correct.
- Requiring the buyer's community VAT number for KBAET/EUFAD37 is legally right (Áfa tv. 169. § d) db) and
  the NAV mapping table).

**PR #134: gaps and errors**
1. Code comments cite "NAV validation #69" for KBAET. KBAET is **#67**
   (`INCORRECT_LINE_DATA_VAT_STATUS_VAT_DATA_MISMATCH_KBAET`). #69 is EUFAD37. NAV's validation
   checks only customerVatStatus=OTHER. The community-VAT-number requirement comes from 169. § and
   the spec table, so cite those.
2. **No HO case.** Services to non-EU business clients (place of supply outside the EU) are a
   core expat-freelancer scenario. Today they can only be mis-filed as ATK or EUFAD37.
3. Missing EAM (export of goods), NAM, EUFADE and EUE, plus `marginSchemeIndicator` (4
   values) with the mandatory 169. § p)/q) wording.
4. KBAUK is offered with no guard for validation #68 (buyer must be PRIVATE_PERSON or OTHER) and
   no capture of the 259. § 25. new-vehicle data required by 169. § o). Suggest hiding KBAUK
   from EVs, or requiring that data.
5. The legal reference for AAM/TAM is only a label ("Alanyi adómentes" / "Tárgyi adómentes").
   169. § m) accepts "any clear indication", so this is probably sufficient, but an optional
   legal-reference field (e.g. "Áfa tv. 85. § (1) e)") is advisable for TAM. Needs professional
   view.
6. 0% `normal` lines are still allowed in `VAT_RATES` with no Annex 3/B restriction (2.1).

**PR #135 (`feat/oss-rates-and-invoice-languages`)**
1. The OSS table equals the EC *Your Europe* table but is stale against TEDB: **AT super-reduced
   4.9% (food, from 2026-07-01) is missing** and **EE reduced 13% (accommodation) is missing**.
   Minor: EL parking 13 (TEDB) is absent, and AT parking 13 is in YE but not typed as parking in TEDB.
   Recommend TEDB as the primary source, with `effectiveFrom` taken from TEDB's `situationOn`
   instead of the research-pinned 2026-12-01.
2. `vat.ts` in #135 still has the **old, wrong KBAET text** ("– új közlekedési eszköz"), which is
   KBAUK's meaning and which #134 fixes. The two PRs edit `resolveVatExemptionReason` in conflicting
   ways (#134 adds a `language` param for EUFAD37; #135 adds a `locale` param and FAD/AAM/KBAET
   foreign mentions). Merge order matters. After merging, the KBAET foreign text ("Art. 138
   Directive") must stay attached to the corrected KBAET meaning.
3. `checkOssEligibility` blocks AAM users from OSS as an "open question". Correctly left as
   TODO(needs-human-review). Not resolved here.
4. OSS invoices also need a NAV case mapping (EUE? see 2.2), which neither PR defines.

---

## 3. NAV eNyugta (receipt data report) production endpoint

| Item | Finding | Source | Confidence |
|---|---|---|---|
| Spec | "NAV Nyugta-adatszolgáltatás – Számítógéppel kiállított nyugta-adatszolgáltatási REST API", **v1.3, 2026-08-31** (v1.0 2026-07-01; v1.2 2026-08-25 added "Teszt és éles végpontok") | https://github.com/nav-gov-hu/eRECEIPT/blob/HEAD/docs/specification/NAV_Nyugta_adatszolgaltatas_IF_specifikacio_v1.3.pdf (document history) | high |
| Test base | `https://bv-receipt-if.enyugta.nav.gov.hu/v1`, UAM test `https://uam-test.nav.gov.hu/kezdolap` | spec §4.1 (p. 40) | high, matches `lib/nav-receipt/environment.ts` |
| **Production base** | **`https://receipt-if.enyugta.nav.gov.hu/v1`**, UAM `https://uam.nav.gov.hu/kezdolap`. Same 10 resources (`/auth/token`, `/receipt/{list,create,detail,modify,invalidate}`, `/issuing-software/{create,list}`, `/vat-category/list`, `/currency/list`) | spec §4.2 (p. 40) | high (published by NAV). DNS resolves (84.206.53.5). **No HTTP call made** |
| Is production live? | The legal obligation has applied since **2026-09-01** (3 calendar days after issue, aggregated daily by VAT rate). NAV press says M2M reporting from own systems is possible. No fines Sept–Dec 2026; **fines possible from 2027-01-01** | https://nav.gov.hu/ado/enyugta/nyugtaadat-szolgaltatas; https://nav.gov.hu/sajtoszoba/hirek/A_NAV_segit_negy_honapos_atallasi_idoszak_a_nyugtaadat-szolgaltatasban (2026-08-04) | high on obligation. **Medium on "M2M production accepting traffic"**: no NAV page says this in so many words, and we must not probe it |
| Registration | **No software-vendor certification or registration with NAV.** Any software that sends spec-conformant XML may use the interface. Per taxpayer: (1) valid tax number, and the representative can log in to NAV Felhasználókezelő via KAÜ; (2) create a **technical user** with the receipt-reporting permission (web users cannot use the API); (3) primary user generates the **aláírókulcs + cserekulcs**; (4) before the first report, register the software name via **`/issuing-software/create`** (spec 2.1.7, and CreateReceipt rule 2) | spec "Adózókra vonatkozó használati követelmények" (p. 5), "Nyugta kiállító szoftverre vonatkozó technikai követelmények" (p. 5–6), §2.1.7 | high |
| Deadline change to 7 days | Reported by adozona as a pending amendment | not found in official text | **UNVERIFIED** |

**Implication for `lib/nav-receipt/environment.ts` (for the implementer and human sign-off, not
done here):** the comment "there is no verified production host" is out of date. NAV publishes
the production host. The guardrails should stay as they are: the `NAV_PRODUCTION_ENABLED` kill
switch, no production calls from code paths exercised in tests/CI, and no committed credentials.
Adding the production URL is NAV-production-gated under CLAUDE.md and needs explicit owner sign-off.

---

## Open TODOs (sourced gaps, not guesses)

- TODO(source): Szja tv. section that makes the átalány income up to ½ annual minimum wage
  SZJA-exempt (NAV states the rule; the njt text search did not pinpoint the section).
- TODO(source): 2026. évi LXXVI. tv. §§ 6–8 (new KATA amounts) from the Magyar Közlöny 2026/183
  text. The njt time-state does not render them yet.
- TODO(source): promulgated act repealing Gktv. 34/A. § (MKIK), with number and MK issue.
- TODO(source): 2027 minimum wage and guaranteed wage minimum decree.
- TODO(source): contents of Áfa tv. 3/B. számú melléklet (0% goods).
- TODO(source): NAV OSA case code for OSS B2C supplies (EUE assumed, unconfirmed).
- TODO(source): residence-permit income rule (OIF / Btátv. implementing decree), if the FAQ entry
  is kept.
- Re-check TEDB in January 2027 for 2027 rate changes. Re-check the MNB base rate before quoting the
  late-payment percentage.

## Change flags vs previous year-file

No `lib/tax/rules/<year>.ts` exists in the repo (Phase 3 not started), so there is no in-repo diff.
For a future `2026.ts` vs `2027.ts`, these values change (sourced above): átalányadó cost ratio
45% to 50%; AAM 20M to 22M; KATA regime replaced (50,000 Ft to 100,000 / 50,000 Ft, cap 18M
to 22M, payers allowed); MKIK abolished; minimum wage (unknown). 2025 to 2026 changes already in
the FAQ: cost ratio 40% to 45%; szocho minimum base 112.5% to 100% of the minimum wage; AAM 18M to 20M;
quarterly contribution filing for all EVs.

---

Draft only — requires validation by a licensed Hungarian tax professional before use in a shipped calculation.
