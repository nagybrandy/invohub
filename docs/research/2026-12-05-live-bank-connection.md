# Live bank connection ("Autokassza-style"): research (2026-12-05)

**Question:** what does InvoHub need so that bank transactions arrive by
themselves and invoices get matched and marked paid, in the spirit of
Számlázz.hu Autokassza?

**Status:** research only. No code. Under CLAUDE.md, Phase 2 needs a
provider and security review before any code touches a live bank or PSD2
connection. Only exact, unambiguous matches may auto-confirm.

This builds on `docs/plans/2026-12-04-bank-integration.md`. It updates
some of that plan's provider facts: GoCardless now refuses new signups,
and the fee and licence details are new.

**How sources are marked:**
- Every factual claim has a source link.
- **[unverified]** means I could not confirm the claim from a primary
  source, or the sources conflict.
- **[estimate]** marks my own judgement.
- Sources were read on 2026-12-05.

---

## 0. Summary

- **Route:** use a licensed aggregator under its licence (route 2b). Do
  not register InvoHub as an AISP now. Do not build bank-by-bank
  corporate APIs.
- **Providers to shortlist:**
  - **Enable Banking.** It has its own Finnish AISP licence and a
    Hungary page naming OTP, K&H, Raiffeisen and MBH. It does not store
    account data. It has a free sandbox and a free "restricted mode" for
    the owner's own accounts.
  - **Salt Edge Partner Program.** It is built for companies without a
    licence. Billingo has used Salt Edge since 2020. Callbacks are signed.
  - **finAPI** as a fallback. It is BaFin-licensed, claims Hungarian
    coverage, and sends its bank list on request.
- **Excluded:** GoCardless Bank Account Data. Its signup page says new
  signups are disabled.
- **Cost:**
  - Sandbox and evaluation: €0.
  - Production through an aggregator: probably a few hundred to about
    €1,000 a month at InvoHub's scale **[estimate]**. Salt Edge's
    self-serve Growth tier is listed "from $500/month". Enable Banking
    quotes on request and has a monthly minimum.
  - Own MNB AISP registration: at least the 2,000,000 Ft MNB fee, plus
    PI insurance, eIDAS certificates, a DORA-grade ICT risk framework,
    and ongoing MNB reporting.
- **Engine fit:** the existing matching engine plugs in unchanged.
  `bank_transaction.source` already allows `"provider"`. The set-level
  auto-confirm gate in `lib/bank-matching/auto-confirm.ts` stays the
  only place that auto-confirms.

---

## 1. How Számlázz.hu Autokassza works

**Mechanism.** Számlázz.hu says Autokassza runs under its own AISP
licence from the Magyar Nemzeti Bank. It describes the data as arriving
"in real time once received from the bank"
([tudastar.szamlazz.hu: autokassza bank integration](https://tudastar.szamlazz.hu/en/gyik/autokassza-bank-integration)).

The operator is KBOSS.hu Kft. It is on the MNB/EBA list of registered
Hungarian AISPs, alongside Aggreg8, Billingo, PwC and others
([FinTechZone, 2023-08-29](https://fintechzone.hu/a-pwc-konyvvizsgalo-kft-is-csatlakozott-a-nyilt-bankolashoz-uj-szamlainformacios-szolgaltato-magyarorszagon/)).

So the mechanism is PSD2 account information through Számlázz.hu's own
registration. Two other possibilities are not supported by any source:
- **Statement e-mail parsing.** No source mentions it **[unverified, but
  not indicated anywhere]**.
- **A per-bank partnership beyond PSD2.** The launch was with MagNet
  Bank ([szamlazz.hu: autokassza with MagNet](https://szamlazz.hu/autokassza-with-magnet-bank)).
  Whether that was a partnership beyond PSD2 is **[unverified]**.

**Banks.**
- **Official knowledge base:**
  - CIB
  - K&H
  - MagNet
  - MBH under three listings: ex-MKB, ex-Budapest Bank and ex-Takarék
  - OTP
  - UniCredit
  - Wise
  ([tudastar.szamlazz.hu](https://tudastar.szamlazz.hu/en/gyik/autokassza-bank-integration))
- **A July 2026 article adds** Erste, Raiffeisen and Binx
  ([biztosdontes.hu, 2026-07-21](https://biztosdontes.hu/cikkek/automatizacio-binx-vallalkozoi-szamla)).
  Binx sponsored that article.
- **Pricing page** says "10 pénzintézettel"
  ([szamlazz.hu/packages-and-prices](https://szamlazz.hu/packages-and-prices)).
- **No source lists** Gránit or Revolut.

**Consent renewal.**
- 180 days: K&H, MBH, OTP and UniCredit.
- 90 days: CIB, MagNet and Wise.
- Reminders go out 8 days and 2 days before expiry
  ([tudastar.szamlazz.hu](https://tudastar.szamlazz.hu/en/gyik/autokassza-bank-integration)).
- The Binx connection needs renewal only every 365 days
  ([biztosdontes.hu](https://biztosdontes.hu/cikkek/automatizacio-binx-vallalkozoi-szamla)).

**Matching behaviour.**
- The payer's transfer reference must contain the invoice or díjbekérő
  number.
- A paid díjbekérő triggers an automatic invoice.
- Manual pairing is the fallback.
- Several accounts, including accounts at different banks, can be
  connected.
- Only the owner, admin and accountant roles can see transactions.
- Source: [tudastar.szamlazz.hu](https://tudastar.szamlazz.hu/en/gyik/autokassza-bank-integration).
- Partial-payment rules are not documented.

**Pricing.** Autokassza is part of these packages
([szamlazz.hu/packages-and-prices](https://szamlazz.hu/packages-and-prices)):
- **#digital:** 2,890 Ft + áfa a month.
- **#profi:** 3,790 Ft + áfa a month.
- **#free and #start:** not included.
- No per-bank fee is shown.

**Lesson for InvoHub.**
- Users expect the bank connection to come with a mid-tier plan.
- Users expect renewal reminders.
- Matching keys on the invoice number in the reference.
- InvoHub's stricter gate is a deliberate difference, not a gap. The gate
  requires a strong invoice number, the exact outstanding amount, and no
  competing transfer.

---

## 2. Legal routes for InvoHub

### (a) InvoHub (DigitalConto Kft.) registers as its own AISP with the MNB

**Legal basis: Fsztv., Act CCXXXV of 2013**
([njt.jog.gov.hu](https://njt.jog.gov.hu/jogszabaly/2013-235-00-00)):

**Notification, not a licence.**
- § 5(1)a: an AISP-only firm operates on prior notification
  ("előzetes bejelentés alapján").
- § 20/A(1): it notifies the MNB before it starts.
- The MNB says it runs no licensing procedure for AIS-only firms; the
  activity only has to be notified ("nem folytat le engedélyezési
  eljárást, ez a tevékenység csak bejelentésköteles")
  ([MNB FAQ on payment institution procedures](https://www.mnb.hu/letoltes/1-3-1-2-eljarassal-kapcsolatos-gyakori-kerdesek-es-valaszok-penzforgalmi-intezmeny.pdf)).
  I took this from a search-result excerpt. mnb.hu timed out from here,
  so I could not read the guide
  ([MNB AIS registration guide](https://www.mnb.hu/letoltes/registration-of-the-activity-of-enterprises-providing-solely-account-information-services.pdf))
  itself **[partly unverified]**.
- The MNB decree on reporting sets the first report within 5 working
  days of starting operations
  ([29/2025 MNB rendelet](https://njt.jog.gov.hu/jogszabaly/2025-29-20-2C)).
  Which reports this covers is **[unverified]**.

**Required content, § 20/A(2):**
- operating plan
- three-year business plan with budget
- governance and internal control
- incident and complaint procedures
- procedure for access to sensitive payment data
- business continuity
- security policy and risk assessment
- organisational structure
- use of agents or outsourcing
- managers' identification and fit-and-proper documents
- founding deed
- a statement that the head office is in Hungary

**Capital.** No initial capital requirement. Under § 2(3), the capital
and own-funds sections (§§ 11–15, 17) do not apply to AIS-only firms
([njt.jog.gov.hu](https://njt.jog.gov.hu/jogszabaly/2013-235-00-00)).

**Insurance.**
- § 13/A(2) requires professional liability insurance or a comparable
  guarantee. It must cover liability for unauthorised or fraudulent
  access to account information
  ([njt.jog.gov.hu](https://njt.jog.gov.hu/jogszabaly/2013-235-00-00)).
- The minimum sum comes from the EBA formula in EBA/GL/2017/08
  ([EBA](https://www.eba.europa.eu/guidelines-criteria-how-stipulate-minimum-monetary-amount-professional-indemnity-insurance-under)).
  The MNB applies it through Recommendation 5/2018: the applicant
  calculates the amount itself, as an annual figure, and reviews it
  every year
  ([MNB 5/2018](https://www.mnb.hu/letoltes/5-2018-szakmai-felelossegbiztositas.pdf)).
- The premium is **[unverified]**. Ask a broker.

**Fee.** The administrative fee for registering an AIS-only payment
institution is **2,000,000 Ft**, under § 3(4) of MNB Decree 23/2026
(VI. 30.)
([njt.jog.gov.hu](https://njt.jog.gov.hu/jogszabaly/2026-23-20-2C)).
The earlier decree set 800,000 Ft.

**Timeline.** I found no statutory decision deadline for the § 20/A
notification **[unverified]**. Plan for **4–9 months** in total,
including drafting the policies **[estimate]**.

**Ongoing obligations.**
- Supervisory reporting to the MNB starts once the registration decision
  is final ([55/2024 MNB rendelet](https://net.jogtar.hu/jogszabaly?docid=a2400055.mnb)).
- DORA (EU 2022/2554) has applied since 17 Jan 2025. Recital 37 brings
  AISPs into scope ([CSSF circular 25/882](https://www.cssf.lu/wp-content/uploads/cssf25_882eng.pdf);
  [springlex Art. 2](https://www.springlex.eu/en/packages/dora/dora-regulation/article-2/)).
  That means an ICT risk framework, incident reporting and
  third-party register.
- The MNB enforces IT security. Aggreg8, a Hungarian AISP, was fined
  and given IT-security measures in Nov 2024
  ([MNB decision](https://alk.mnb.hu/data/cms2627629/keksz_43900230.pdf)).

**Technical access.**
- Own eIDAS QWAC and QSealC certificates.
- A connection to each bank's PSD2 API, or a technical service provider.
  For example, Enable Banking runs as a technical provider for licensed
  TPPs, on a single-tenant setup
  ([Enable Banking FAQ](https://enablebanking.com/docs/faq)).
- Certificate cost is **[unverified]**. The only figure found,
  €2,000–10,000/yr, comes from a biased blog
  ([dev.to](https://dev.to/johnfrandsen/gocardless-bank-account-data-alternatives-what-to-use-when-signups-are-disabled-326d)).

**Verdict:** this is feasible, since KBOSS and Billingo did it. It is
too heavy for InvoHub's stage. Revisit when aggregator fees exceed the
cost of running a compliance function **[estimate]**.

### (b) A licensed aggregator, under its licence

**How each provider handles it:**
- **Salt Edge Partner Program.** Companies without a PSD2 licence use
  Salt Edge's APIs "under their License". Salt Edge holds the licence,
  the eIDAS certificates and the bank onboarding
  ([saltedge.com/partner_program](https://www.saltedge.com/partner_program);
  [docs v6: Partner = no licence](https://docs.saltedge.com/v6/)).
- **Enable Banking.** Production API calls rely on "Enable Banking
  acting as an authorised AISP", registered with FIN-FSA
  ([enablebanking.com/terms](https://enablebanking.com/terms)).
  Customer production apps need a contract and company KYB
  ([FAQ](https://enablebanking.com/docs/faq)).
- **Yapily.** Through Yapily Connect, users see "Yapily Connect Ltd/UAB"
  at the bank. Yapily's EU entity is Lithuanian
  ([docs.yapily.com](https://docs.yapily.com/tools-and-services/yapily-connect/overview)).

**Does InvoHub need an MNB registration in this model?** It depends on
the contract.
- **Not an agent.** If the aggregator contracts with the end user
  directly, and InvoHub only receives data on the user's instruction,
  InvoHub is not providing a payment service. Then no MNB filing is
  needed **[legal conclusion, unverified, ask the lawyer]**.
- **Agent ("pénzforgalmi közvetítő").** An agent acts "nevében, javára
  és kockázatára", that is in the name of, for, and at the risk of the
  institution (Fsztv. § 3 pt 29). Only a registered agent may act
  (§ 55(1)–(2)). The MNB decides within two months of a complete
  notification (§ 55(4b)). An EEA institution using agents in Hungary
  must name a central contact point in Hungary (§ 55(4a))
  ([njt.jog.gov.hu](https://njt.jog.gov.hu/jogszabaly/2013-235-00-00)).
  The fee to register an agent is 110,000 Ft (23/2026 MNB rendelet
  § 17(4), [njt](https://njt.jog.gov.hu/jogszabaly/2026-23-20-2C)).
  For an aggregator licensed elsewhere in the EEA, the home regulator
  normally registers the agent and passports it **[unverified for the
  Hungarian procedure]**.
- **No source found** says that Salt Edge or Enable Banking require
  partners to register as agents.
- In the UK, Yapily runs FCA-registered agents
  ([FCA register example](https://www.fca.org.uk/consumers/fca-firm-checker/firm-10516-1054088)).
  So the agent model exists in practice.

**Salt Edge's EU entity.** The UK and the EEA have had no passport since
2020/2025
([FCA TPR page](https://www.fca.org.uk/brexit/temporary-permissions-regime-tpr)).
Whether Salt Edge's EU licence sits with an Irish entity is
**[unverified]**
([freenance.io, secondary](https://freenance.io/fintech/psd2-aisp-licensed-providers-eu-2026-list-tink-truelayer-yapily-salt-edge-plaid-finicity-comparison/)).
Ask Salt Edge which EEA entity holds the licence and whether it covers
Hungary.

**Contracts needed:**
1. **Master services agreement with the aggregator.** Use case, pricing,
   SLA, liability cap. Enable Banking's free terms cap its liability at
   €100 ([terms](https://enablebanking.com/terms)).
2. **Data protection terms.** The roles need a lawyer
   **[unverified]**:
   - Is the aggregator an independent controller towards the end user,
     as an AISP, or InvoHub's processor?
   - Is it a DPA or controller-to-controller terms?
   - Salt Edge requires end users to accept its "End-user Dashboard
     Terms" and privacy policy, built into the partner's own terms
     ([docs.saltedge.com/partners](https://docs.saltedge.com/partners)).
3. **InvoHub ÁSZF and adatkezelési tájékoztató updates** (see §4).
4. **Pass-through end-user terms**, if the aggregator requires them.

### (c) Bank-specific corporate APIs or host-to-host

- **OTP.** OTP has a Corporate API. Version 3.8 (July 2025) added
  statement queries as data and as authenticated PDF. A v3.9 description
  is dated 2026-03-16
  ([OTP Corporate API 202507](https://www.otpbank.hu/static/portal/sw/file/Corporate_API_szolg_202507.pdf);
  [v3.9 link from search](https://www.otpbank.hu/static/portal/sw/file/OTP_Bank_CorporateAPI_szolgaltatas_leiro_v3.9_20260316.pdf),
  which returned 404 when fetched).
- **Electra.** Hungarian banks' Electra corporate clients export
  statements as MT940 and CAMT
  ([OTPdirekt Electra interface](https://www.otpbank.hu/static/portal/sw/file/OTPdirekt_Electra_Terminal_interfesz_leiras_2_1.pdf);
  [K&H Electra formats](https://www.kh.hu/documents/20184/239681/Electra+export_import+form%C3%A1tum+le%C3%ADr%C3%A1sa_260729.pdf/deefff9d-f42c-904a-e831-9c5ef12367d5);
  [CIB Automata Lekérdező](https://www.cib.hu/document/documents/CIB/vallalat/CIB-Automata-Lek%C3%A9rdez%C5%91-termin%C3%A1l-_F%C3%A1jlform%C3%A1tumok_20240403.pdf)).

**Verdict: not suitable for EV users.**
- Each bank needs its own contract, often per client.
- Corporate API access is aimed at companies, not at sole proprietors on
  retail-like packages **[estimate]**.
- InvoHub would maintain N integrations.

The useful part is the export formats, which the file import already
covers (camt.053, CSV, MT940 later).

---

## 3. Aggregators covering Hungarian banks

Coverage below is what public sources show. **Every provider must confirm
in writing:**
- its Hungarian bank list;
- whether **egyéni vállalkozói and business** accounts are covered, not
  just retail;
- consent length per bank.

Public coverage pages are often rendered by JavaScript or sit behind a
login. The Salt Edge Hungary page returned "0 Banks" when fetched.

### At a glance

| Provider | Hungarian banks (public evidence) | Pricing | Consent | Data residency | Onboarding / licence |
|---|---|---|---|---|---|
| **Enable Banking** | OTP (private + business via OTPdirekt), K&H, Raiffeisen, MBH (3 separate APIs), Oberbank ([HU page](https://enablebanking.com/docs/markets/hu/)). Erste, CIB, UniCredit, MagNet, Gránit, Revolut, Wise not on the HU page **[unverified]** | Volume-based (accounts and payments a month) with a monthly minimum, quote via info@enablebanking.com ([FAQ](https://enablebanking.com/docs/faq)). Sandbox and restricted mode (own linked accounts) free ([terms](https://enablebanking.com/terms)) | `maximum_consent_validity` per bank, "for most ASPSPs 180 days". No refresh, re-authorise. Handle early `EXPIRED_SESSION` ([FAQ](https://enablebanking.com/docs/faq)) | Does "not store, cache, or process data" beyond delivering it ([FAQ](https://enablebanking.com/docs/faq)). Hosting location **[unverified]** | Own FIN-FSA AISP licence ([terms](https://enablebanking.com/terms)). Contract + KYB. Production needs terms, privacy links and a DPO e-mail ([FAQ](https://enablebanking.com/docs/faq)) |
| **Salt Edge (Partner Program)** | 2020 Billingo launch: Erste, OTP, CIB, Raiffeisen, K&H, UniCredit, Budapest Bank, MKB, ING ([Salt Edge blog](https://blog.saltedge.com/billingo-salt-edge-open-banking/)). 2025 third party: OTP, K&H, UniCredit, Erste, Raiffeisen, "20+ APIs" ([Noda, 2025-07-16](https://noda.live/articles/open-banking-in-hungary)). Current list **[unverified]** | Basic free (100 live connections, limited time). Growth "from $500/month". Enterprise custom ([product page as indexed](https://saltedge.com/products/spectre)) **[partly unverified: page did not render pricing when fetched]**. Partner pricing not public | `period_days` per consent (90 in the example). Bank limit `max_consent_days`. Reconnect and refresh mandatory. Background fetch at most 4 per 24 h for PSD2 banks, daily refresh default ([docs/partners](https://docs.saltedge.com/partners)) | ISO 27001:2022, SOC 2 Type II ([security](https://www.saltedge.com/company/security); [blog 2026-07](https://blog.saltedge.com/data-protection-in-open-banking/)). Hosting location **[unverified]** | Partner uses Salt Edge's licence. Sales confirms eligibility. End users accept Salt Edge dashboard terms. Go-live checklist: signed requests, fake banks, revoke on delete, 2FA, incident e-mail ([docs/partners](https://docs.saltedge.com/partners)) |
| **finAPI** | Hungary listed for AIS and PIS. Bank list "on request" ([finapi.io](https://finapi.io/en/products/country-coverage)). Third-party test sheet: CIB, Erste, K&H, OTP, Raiffeisen, UniCredit "working" **[unverified, unknown author]** | Not public | **[unverified]** | German company, BaFin-licensed ([finapi.io](https://finapi.io/en/products/country-coverage)). Hosting **[unverified]** | Licence-sharing model for unlicensed clients **[unverified]** |
| **Yapily** | No Hungarian bank list found **[unverified]** | £200–500 a month entry, per a biased third party ([dev.to](https://dev.to/johnfrandsen/the-cheapest-open-banking-apis-for-small-businesses-and-indie-builders-in-2026-5cab)) **[unverified]** | **[unverified]** | EU entity Yapily Connect UAB, Bank of Lithuania ([Yapily](https://www.yapily.com/blog/compliance-regulatory-clarification-open-banking/)) | Yapily Connect: Yapily's licence, its branding at the bank, its redirect URL ([docs](https://docs.yapily.com/tools-and-services/yapily-connect/overview)) |
| **Tink (Visa)** | Sources conflict on whether Hungary is covered for account data ([openbankingtracker](https://openbankingtracker.com/country/hu); [openbankingcompare](https://www.openbankingcompare.com/providers/tink)) **[unverified]** | "Custom pricing" ([tink.com/pricing](https://tink.com/pricing)). €0.50 per user a month per 2025 third parties **[unverified]** | **[unverified]** | **[unverified]** | Enterprise sales |
| **Token.io** | Claims 92% of Hungarian bank accounts. Focus is pay-by-bank ([search summary of token.io pages](https://www.openbankingtracker.com/token)) **[unverified, conflicting]** | Not public | **[unverified]** | **[unverified]** | Payments-first, not a fit for AIS |
| **GoCardless Bank Account Data** | Had UniCredit HU among others ([openbankingtracker](https://openbankingtracker.com/gocardless/unicredit-bank-hungary-zrt)) | Free tier removed ([dev.to](https://dev.to/johnfrandsen/the-cheapest-open-banking-apis-for-small-businesses-and-indie-builders-in-2026-5cab)) | Up to 180 days in the EEA | n/a | **Closed to new customers:** "New signups for Bank Account Data are currently disabled" ([bankaccountdata.gocardless.com](https://bankaccountdata.gocardless.com/new-signups-disabled), fetched 2026-12-05). GoCardless is now "a Mollie company" ([support FAQ](https://support.gocardless.com/hc/en-au/articles/24187025310620-Mollie-to-acquire-GoCardless-Customer-FAQs)). **Excluded** |
| *Aggreg8 (HU AISP)* | First Hungarian AISP. Bank list not public ([Noda](https://noda.live/articles/open-banking-in-hungary)) | Not public | — | Hungary | Fined by the MNB in Nov 2024 over IT security ([MNB](https://alk.mnb.hu/data/cms2627629/keksz_43900230.pdf)). Do proper due diligence before considering it |

### Bank-by-bank (OTP, K&H, Erste, MBH, Raiffeisen, UniCredit, CIB, Gránit, Magnet, Revolut, Wise)

**OTP**
- Enable Banking: ✓, private and business
  ([HU page](https://enablebanking.com/docs/markets/hu/)).
- Salt Edge: ✓, in the 2020 list.
- Számlázz.hu: ✓.

**K&H**
- Enable Banking: ✓. Redirect flow. The IBAN is needed before the
  redirect. SCA by mobile app, SMS or ViCA.
- Salt Edge: ✓.

**Raiffeisen**
- Enable Banking: ✓. The user ID, IBAN and currency are needed before
  the redirect.
- Salt Edge: ✓.

**MBH**
- Enable Banking: ✓, but MBH still runs three separate APIs, one each
  for ex-MKB, ex-Budapest Bank and ex-Takarék.
- Salt Edge: the 2020 list had Budapest Bank and MKB.

**Erste**
- Salt Edge: ✓ in 2020.
- Enable Banking: **not on its HU page [unverified]**.
- The Erste Group–Salt Edge partnership covers Austria and Romania
  ([Salt Edge blog 2024-10](https://blog.saltedge.com/erste-group-salt-edge-multi-banking-services-cee-region/)).

**UniCredit and CIB**
- Salt Edge: ✓ in 2020.
- Enable Banking: **[unverified]**.

**Gránit and MagNet**
- Listed as banks with some aggregator connection.
- No aggregator confirmed by name **[unverified]**.
- Számlázz.hu supports MagNet.

**Revolut and Wise**
- Their Hungarian customers usually have Lithuanian or Belgian
  institutions behind the account, so coverage comes through those
  markets **[unverified]**.
- Számlázz.hu supports Wise.
- A third party says Billingo supports both
  ([search result](https://biztosdontes.hu/cikkek/vallalkozoi-mobilbank-amit-a-konyvelod-is-hasznalhat))
  **[unverified]**.

**Personal vs business**
- OTP is the only bank where a source confirms business accounts.
  Enable Banking notes that OTP's OTPdirekt channel serves both
  ([HU page](https://enablebanking.com/docs/markets/hu/)).
- Every other bank needs written confirmation. EVs often hold
  retail-style "vállalkozói" accounts.

### The 180-day rule

- **Current rule.** Delegated Regulation (EU) 2022/2360 added Art. 10a
  to the SCA RTS. The bank must not ask for SCA again on AISP access
  for up to 180 days after the first SCA. The window was extended from
  90 days.
  ([EUR-Lex 2022/2360](https://eur-lex.europa.eu/eli/reg_del/2022/2360/oj/ron);
  [EBA final report](https://www.it-finanzmagazin.de/wp-content/uploads/2022/04/Final-Report-on-the-amendment-of-the-RTS-on-SCACSC.pdf)).
- **In practice** banks still differ. Számlázz.hu shows 90 days for CIB,
  MagNet and Wise
  ([tudastar](https://tudastar.szamlazz.hu/en/gyik/autokassza-bank-integration)).
- **Design implication:** read the expiry per connection from the
  provider. Never assume 180 days.
- **Coming change.** PSR/PSD3 was provisionally agreed on 27 Nov 2025
  ([European Parliament](https://www.europarl.europa.eu/news/en/press-room/20251121IPR31540/payment-services-deal-more-protection-from-online-fraud-and-hidden-fees)).
  - Banks will have to offer **permission dashboards**.
  - Sources disagree on whether the 180-day reauthentication moves to
    the AISP or disappears ([Taylor Wessing](https://www.taylorwessing.com/en/insights-and-events/insights/2025/11/eu-lawmakers-strike-a-deal-on-payments-reforms),
    [Worldline, 2026-03-10](https://worldline.com/en/home/main-navigation/resources/blogs/2026/the-scope-and-timeline-are-locked-in-for-psd3-and-psr-what-should-psps-know)).
  - Targeted application is around 2027–2028 **[unverified: final OJ
    text not checked]**.
  - Build the reconsent flow anyway, and keep it configurable.

---

## 4. What InvoHub itself needs

### 4.1 Consent UX

**Entry point.** Settings → Bank → "Bank összekötése".

**Steps:**
1. Bank picker, from the provider's institution list filtered to Hungary.
2. A plain-language screen saying:
   - what is read: accounts, balances, transactions;
   - for how long: the provider's `valid_until`;
   - who the licensed provider is, as its own legal entity;
   - that InvoHub never sees the bank password.
3. Redirect to the bank for SCA. Most Hungarian banks need the user to
   open the mobile app by hand
   ([Enable Banking HU](https://enablebanking.com/docs/markets/hu/)).
   Salt Edge's widget must open in a new window, not an iframe or
   webview ([docs/partners](https://docs.saltedge.com/partners)).
4. Callback. Then account selection: only the business accounts the
   user ticks.

**Ongoing:**
- **Connections list:** bank, account, status, expiry date, last sync,
  "Megújítás" and "Leválasztás".
- **Disconnecting** revokes the consent at the provider. Salt Edge
  requires that on delete ([docs/partners](https://docs.saltedge.com/partners)).
  Imported transactions are kept, as Számlázz.hu does.
- **Roles.** Who may connect, view and decide follows the owner decision
  of 2026-12-05:
  - accountants may confirm matches;
  - viewers can read but not change.
  - Connecting a bank should be **owner/admin only [estimate]**.
- **Banners:** "Bank sync paused: renew consent" or "Bank unavailable"
  when the provider reports a status change.

### 4.2 Token storage and encryption

- Store only what the provider needs: connection id, consent id, expiry,
  status. Never bank credentials.
- If the provider issues an access or refresh token or session id per
  user, encrypt it at rest. Use the same envelope as the NAV secrets in
  `lib/nav/credentials.ts`:
  - AES-256-GCM;
  - format `gcm2:<kid>:<iv>:<tag>:<ct>`;
  - key from env with a rotation script.
- Use a **separate key**, `BANK_PROVIDER_KEY` / `_KEY_ID` /
  `_PREVIOUS_KEYS`, so that one leaked key does not expose both NAV and
  bank access.
- The provider API secret, private signing key and webhook verification
  key live only in Vercel env. The **owner** adds them; agents never
  handle them.
- Transaction rows are personal and financial data:
  - limit access to the owning user's tenant, through `requireSession()`
    and user scoping as in the existing `/api/bank/*` routes;
  - set a retention period in the privacy notice.

### 4.3 Webhooks vs polling

- **Use both.** Webhooks or callbacks are the trigger. A daily Vercel
  cron, next to the existing `/api/reminders/run` and
  `/api/cron/nav-receipt-report`, catches anything missed.
- **Verify webhooks:**
  - Salt Edge signs every callback with SHA-256 over
    `callback_url|post_body`, using its private key; verify against the
    published public key
    ([docs v6](https://docs.saltedge.com/v6/), [docs/partners](https://docs.saltedge.com/partners)).
  - Callbacks are HTTPS-only in live mode and do not follow redirects.
  - Reject an unsigned or stale callback.
  - Treat a callback as a *hint*: re-fetch from the provider. Never trust
    the payload body for amounts.
- **Polling budget:**
  - PSD2 limits unattended background access to 4 calls per 24 h per
    account; Salt Edge enforces it
    ([docs/partners](https://docs.saltedge.com/partners)).
  - So "real time" is really "a few times a day" unless the user is
    present **[estimate based on the cap]**.
  - Set expectations in the UI.
- **Idempotency.** Reuse `bank_transaction_user_dedupe_unique_idx`. Use
  the provider's transaction id or `bankRef` as `dedupeKey`, with the
  existing hash fallback.
- **Pending vs booked.** Import **booked** transactions only. Match on
  the booking date, per the 2026-12-05 owner decision.
- **Retries.** Retry with backoff. After N failures, put the connection
  in `error`, log it the same way as the cron log (#112), and notify the
  user.

### 4.4 Reconsent flow

- Store `valid_until` per connection, taken from the provider and never
  assumed.
- Notify **8 days and 2 days** before expiry, matching Számlázz.hu, in
  the app and by e-mail.
- On expiry:
  - set the status to `expired`;
  - stop syncing;
  - show a one-click "Megújítás" that restarts the SCA redirect for the
    same bank and account.
- Handle early expiry or revocation: `EXPIRED_SESSION` at Enable Banking
  ([FAQ](https://enablebanking.com/docs/faq)), `AispConsentExpired` and
  `PartnerConsentRevoked` at Salt Edge
  ([docs v6](https://docs.saltedge.com/v6/), [partners](https://docs.saltedge.com/partners)).
- After renewal, backfill from the last booked date, within the bank's
  history window, and rely on dedupe.

### 4.5 DPIA, adatkezelési tájékoztató, ÁSZF, DPA

**DPIA: required [legal conclusion, lawyer to confirm].**
- The NAIH mandatory DPIA list includes "combining data from various
  sources for matching or comparison" (item 24)
  ([NAIH 35(4) list](https://naih.hu/data-protection/gdpr-35-4-mandatory-dpia-list)).
  Matching bank data to invoices is exactly that.
- The DPIA should cover:
  - **Silent-party data:** payers' names, IBANs and remittance text.
    EDPB Guidelines 06/2020 limit processing to what the service needs
    ([EDPB consultation material](https://edpb.europa.eu/sites/default/files/webform/public_consultation_reply/200915_edpb-psd2-guidelines-response_vzbv.pdf);
    final v2.0 text **[not read]**).
  - Retention.
  - Access by accountants.
  - Breach scenarios.
  - Provider transfers outside the EEA, if any.

**Adatkezelési tájékoztató (/adatkezeles):**
- new purpose: payment matching;
- data categories: account, transactions, counterparty data;
- legal basis: contract performance, plus the PSD2 explicit consent at
  the provider;
- recipients: the provider as an independent controller or processor;
- retention;
- data-subject rights;
- **payers who are not InvoHub users.**

**ÁSZF (/aszf):**
- the bank-connection service description;
- the provider's role and terms incorporated;
- that the connection depends on the bank and provider (no SLA on bank
  uptime);
- that renewal is the user's job;
- that auto-confirm applies only to exact matches;
- that the user is responsible for reviewing the queue;
- which plan includes it, with pricing as for Számlázz.hu's #digital.

**DPA or controller terms with the provider.** The lawyer must classify
the roles; see §2(b).

**Marketing:**
- No claim until the feature has shipped and passed its gate.
- Never "real-time" if polling caps apply.
- Never "replaces your accountant".

### 4.6 Security and provider review (gate items from CLAUDE.md)

Record the review as an ADR in `docs/decisions/` before any real-provider
code is merged. Run the `security-reviewer` agent and get a human
sign-off.

1. **Provider due diligence.**
   - Licence entity and EBA register entry, including the Hungarian
     passport.
   - ISO 27001 / SOC 2 evidence.
   - Incident history.
   - Sub-processors and hosting region.
   - Liability cap and SLA.
   - Exit plan: data export, revoking all consents.
2. **Secrets.** Provider keys only in Vercel env. A separate encryption
   key for per-connection tokens. A rotation procedure.
3. **Webhook authenticity.** Signature verification, replay window, HTTPS
   only, re-fetch rather than trust the payload. Tests for a bad
   signature, a replay, and a wrong user or connection id.
4. **Tenant isolation.** Every connection, account and transaction row is
   scoped to `userId`. A callback can only touch the connection it names
   and that connection's owner.
5. **Idempotency.** A webhook storm or a cron re-run makes no duplicate
   transactions, matches or payments. Dedupe and the row locks already in
   `confirmAllocations` / `undoMatch` must hold.
6. **Failure modes**, each covered by tests with a fake provider:
   - consent expired or revoked;
   - bank down;
   - rate limit (4/day);
   - partial page;
   - currency mismatch;
   - reversal or chargeback;
   - duplicate bank ids;
   - the provider changing a transaction after booking.
7. **Audit log.** Connect, renew, revoke, sync, auto-confirm and undo all
   go to `bank_match_event` or a new `bank_connection_event`.
8. **Sandbox first.** Every agent and CI run uses the provider's sandbox
   or mock banks only. A live bank is used only from the owner's own
   account in restricted or evaluation mode, after the review, mirroring
   the NAV "test only" rule.
9. **Kill switch.** A feature flag per user, plus a global flag, turns
   provider sync off without a deploy.

### 4.7 How it plugs into the existing matching engine

The release branch (`release/2026-12-05`) already contains:
- the `bank_statement_import`, `bank_transaction`, `bank_match` and
  `bank_match_event` tables;
- `lib/bank/reconcile.ts`;
- the set-level gate `decideAutoConfirm` in
  `lib/bank-matching/auto-confirm.ts`.

`bank_transaction.source` is already `"file" | "provider"` (`lib/bank/types.ts`).

**Plan:**
- **Provider layer.** Add `lib/bank/providers/<name>.ts` behind one
  interface:
  ```
  listInstitutions · startConsent · completeConsent · listAccounts
  · fetchTransactions(since) · revoke
  ```
  This matches the 2026-12-04 plan. Start with a **fake provider** in
  `lib/bank/__fixtures__`.
- **Additive schema:**
  - `bank_connection`: user, provider, external id, encrypted token,
    `valid_until`, status, last_sync_at;
  - `bank_account`: connection, IBAN, currency, ownAccount;
  - nullable `connection_id` on `bank_transaction`;
  - `importId` stays null for provider rows.
- **Sync job.** Map provider transactions to the same `TxRow` shape the
  camt.053 parser produces, then call the **same** import and matching
  path. No second matcher. No provider-specific auto-confirm.
- **The auto-confirm rule is unchanged.** Only `decideAutoConfirm` may
  auto-confirm. It requires all of these:
  - a credit;
  - the same currency;
  - the exact outstanding amount, with no partial payment before;
  - a strong invoice number found in the remittance;
  - exactly one open invoice cited;
  - no competing transfer;
  - the pair never rejected or undone.

  Everything else goes to the existing review queue, including partial
  payments, overpayments, FX and multi-invoice transfers.
- **More automatic, not more lenient.** Live sync means auto-confirms
  happen without a user present. Two consequences:
  - Each auto-confirm must notify the user, for example "3 számla
    automatikusan fizetettnek jelölve", with one-click undo. `undoMatch`
    exists already.
  - A díjbekérő payment **must not** auto-issue an invoice the way
    Számlázz.hu does without a separate owner decision. That is
    invoice issuance and NAV reporting, which is gated.

---

## 5. Recommendation

**Route.** Use (b), a licensed aggregator under its licence.
- Do not register an AISP with the MNB yet.
- Re-evaluate own registration (route a) once monthly aggregator spend
  plus per-connection fees clearly exceed the yearly cost of a
  compliance function. That cost is the 2,000,000 Ft one-off fee plus PI
  insurance plus a DORA/IT-security programme plus reporting
  **[estimate]**.

**Provider.**
- Request quotes from **Enable Banking** and **Salt Edge (Partner
  Program)** at the same time. Ask **finAPI** for its Hungarian bank list
  as a fallback.
- Start technical evaluation with **Enable Banking**:
  - free mock sandbox;
  - free restricted mode on the owner's own OTP/K&H account for
    evaluation;
  - it does not store account data;
  - it has an explicit Hungary page.
- Choose **Salt Edge** instead if its written quote shows broader
  coverage of **business/EV accounts at Erste, CIB, UniCredit and MBH**
  at a comparable price. Billingo's long use of it is a point in its
  favour.
- **GoCardless is out:** signups are closed.

**Cost range:**
- Development and evaluation: €0 in provider fees.
- Production: from about €200 to €1,000 a month at the start
  **[estimate]**. Salt Edge Growth is "from $500/month"; Enable Banking
  has a quote-based monthly minimum.
- One-off: lawyer for the agent question, ÁSZF, privacy notice and DPIA.
  The fee was not researched; get a quote.
- At InvoHub's Pro price (5,990 Ft net), a provider minimum of about
  $500 a month needs several dozen paying bank-sync users to break even
  **[estimate]**. Put bank sync in Pro and Üzlet, the way Számlázz.hu
  puts it in #digital and #profi.

**Steps, in order:**
1. **Owner:** send RFQs to Enable Banking (info@enablebanking.com) and
   Salt Edge (Partner Program demo form), and ask finAPI for its list.
   Ask each for:
   - its Hungarian bank list, including **egyéni vállalkozói/business**
     accounts;
   - consent days per bank;
   - pricing at 50, 200 and 1,000 connected accounts;
   - the monthly minimum;
   - the licensing entity and its Hungarian passport;
   - whether InvoHub must register as an agent;
   - GDPR roles and a DPA template;
   - hosting region and sub-processors;
   - the liability cap and SLA.
2. **Owner + lawyer:**
   - Does the chosen model need any MNB filing by DigitalConto (agent
     under Fsztv. § 55, 110,000 Ft fee), or none?
   - What are the GDPR roles?
   - DPIA (NAIH list item 24).
   - ÁSZF and /adatkezeles updates.
3. **Agents (no live bank):** provider interface, fake provider,
   `bank_connection`/`bank_account` schema (additive), reconsent and
   expiry logic, notification of auto-confirms. All of it is TDD and
   mock-only. It is allowed now because nothing touches a real provider.
4. **Gate:** provider and security review ADR (§4.6). The owner signs
   off.
5. **Agents:** real provider adapter against the **sandbox** only.
6. **Owner:** signs the contract and DPA, completes KYB, and adds the API
   keys and webhook secret to Vercel env.
7. **Pilot:** turn it on for the owner's account only, with restricted
   mode or production behind a per-user flag. Run it for 2–4 weeks next
   to the file import and compare results.
8. **Launch** to the Pro and Üzlet plans, with the legal texts live. Add
   marketing copy only after this point.

**Owner's to-do list, summarised:**
- Contracts: aggregator MSA, DPA or controller terms, KYB.
- MNB: nothing for route (b) unless the lawyer says agent registration is
  needed. If so, a 110,000 Ft fee and up to 2 months for the decision.
  Route (a) is not now.
- Lawyer:
  - the agent question;
  - GDPR roles;
  - the DPIA;
  - ÁSZF and privacy notice text;
  - the silent-party (payer) notice.
- Secrets: the owner adds the provider keys to Vercel. Agents never do.
- Decisions:
  - which plan includes bank sync;
  - whether connecting a bank is owner/admin only;
  - whether a paid díjbekérő may ever auto-issue an invoice (gated:
    NAV and tax).

---

## Open / unverified items to close with the providers and the lawyer

- Current Hungarian bank lists, with business/EV coverage, for Salt Edge,
  Enable Banking and finAPI. Coverage of Erste, CIB, UniCredit, MagNet,
  Gránit, Revolut and Wise.
- Salt Edge's EEA licensing entity and its Hungarian passport. Partner
  Program pricing.
- The Enable Banking monthly minimum. Its hosting location.
- Whether either provider's model makes DigitalConto an agent under
  Fsztv. § 55.
- The PI insurance premium and EBA-formula amount, which matters only
  for route (a).
- The MNB decision timeline for an AIS-only § 20/A notification.
  mnb.hu was unreachable from this session.
- The final PSR text on the 180-day reauthentication.
