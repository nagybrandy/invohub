# Számla fizetési oldal és saját fizetési kapuk (2026-12-05)

Owner-kérés (2026-12-05): kiállításkor a felhasználó **nyilvános fizetési
oldalt** generálhat a számlához, ahol a vevő (a számla buyere) fizet. A
Beállításokban a felhasználó **egy vagy több fizetési kaput** köt be a
**saját kereskedői fiókjával** — a pénz közvetlenül hozzá megy, az InvoHub
soha nem tart pénzt. Kiállításkor kiválasztja, mely bekötött kapukat kínálja
az adott számlán; ha többet, a fizető választ. Prioritás: **Stripe**, aztán
**Revolut**, **Wise**, és ami egyszerű. SimplePay és Barion később
(kereskedői szerződés kell).

Ez **csak terv**, kódváltozás nincs. Minden állítás forrással; amit nem
sikerült elsődleges forrásból ellenőrizni, az **UNVERIFIED** jelölést kap.
Minden forrás elérése: **2026-12-05**.

> **Fázis-megjegyzés.** A CLAUDE.md szerinti fázissorrendben ez egyik
> fázisba sem esik tisztán: a számlázás (1. fázis) kiegészítője, és
> erősen érinti a 2. fázis fizetett/nem fizetett párosítását. Az owner
> kifejezetten kérte, ezért terveztük meg; a marketing a launch gate-ig
> legfeljebb „hamarosan” nyelvezetet használhat (lásd 11. pont).

---

## 0. Ami ma létezik

| Mi | Hol | Megjegyzés |
|---|---|---|
| Fizetési adapter-típusok | `lib/payments/types.ts` | `PaymentProvider = "revolut" \| "barion" \| "manual"` |
| Router | `lib/payments/index.ts` | `createPaymentLink(provider, req)` |
| Kapu-gate | `lib/payments/availability.ts` | `REAL_PROVIDER_IMPLEMENTATIONS` üres → semmi nem „available”; **platformszintű** env kulcsokat vár (`REVOLUT_API_KEY`, `BARION_POS_KEY`) |
| Stub adapterek | `lib/payments/revolut.ts`, `barion.ts` | hamis URL-t adnak, sosem hívnak API-t |
| Route | `app/api/payments+api.ts` | 501 ha a kapu nem elérhető; sikeres esetben `invoice.paymentLink`-et ír |
| Számla oszlopok | `db/schema.ts` `invoice` | `paymentLink`, `paymentMethod` (`transfer\|cash\|card\|other`), `paidAt`, `paidAmount` |
| E-mail sablon | `lib/email/templates/*` | `{{paymentLink}}` placeholder; minta: `https://app.invohub.hu/pay/minta` |
| Saját SaaS Stripe (release worktree) | `lib/billing/*`, `app/api/billing/*`, `app/api/stripe/webhook+api.ts` | aláírás-ellenőrzés raw bodyn, `stripe_event` claim/complete/release idempotencia, 5 perces stale-claim |
| Titkosítás | `lib/nav/credentials.ts` | AES-256-GCM, `gcm2:<kid>:…` formátum, kulcsrotáció |
| Banki párosítás (release worktree) | `lib/bank-matching/auto-confirm.ts`, `lib/bank/reconcile.ts` | csak pontos, egyértelmű párosítás auto-confirm; részfizetés/túlfizetés/FX → review |
| Fizetettnek jelölés | `lib/invoices/service.ts` `markInvoicePaidLocked` | `paidAmount` akkumulál, státuszt `deriveInvoiceStatusFromPayment` számol |
| Rate limit | `lib/api/rate-limit.ts` | in-memory fixed window (példányonként) |

**A mai modell rossz alapon áll:** a stubok platformszintű kulcsot
feltételeznek, vagyis az InvoHub fiókjába folyna a pénz. Ez ütközik az
owner-kéréssel („a pénz közvetlenül a felhasználóhoz megy”), és ha így
élesedne, az InvoHub pénzforgalmi szolgáltatást végezne (lásd 10. pont).
A `lib/payments` modult **kapcsolat-alapúra** kell átírni (minden hívás egy
`payment_gateway_connection` sorral fut), a platformszintű env kulcsok
(`REVOLUT_API_KEY`, `BARION_POS_KEY`) megszűnnek.

---

## 1. Kutatás — Stripe (1. prioritás)

### 1.1 Fióktípus: Accounts v2, „full dashboard”, Stripe viseli a veszteséget

- A **Standard / Express / Custom** típusokat a Stripe ma **legacy**-ként
  kezeli: új platformnak az **Accounts v2 API**-t ajánlja, vagy v1-et
  „controller properties”-zel.
  Forrás: <https://docs.stripe.com/connect/accounts>
- A legacy táblázat szerint Standard fióknál a **csalás- és vitafelelősség
  direct charge esetén a connected accounté**, Express/Custom esetén a
  platformé. Uo.
- Accounts v2-ben a viselkedést két megváltoztathatatlan beállítás adja:
  `defaults.responsibilities.fees_collector` (`stripe` = a Stripe közvetlenül
  a connected accounttól vonja a díjat; `application` = a platform szedi és
  fizeti a Stripe-ot) és `defaults.responsibilities.losses_collector`
  (`stripe` = a Stripe viseli a connected account negatív egyenlegét;
  `application` = a platform). Ha `losses_collector=application`, akkor
  `fees_collector`-nak is `application`-nek kell lennie. A `dashboard` értéke
  `full | express | none`, és **utólag nem módosítható**.
  Forrás: <https://docs.stripe.com/connect/accounts-v2/connected-account-configuration>,
  <https://docs.stripe.com/connect/hosted-onboarding.md?accounts-namespace=v2>
- A Stripe ajánlása **direct charge**-hoz: Dashboard `full` (vagy express /
  embedded), negatív egyenleg felelőse **Stripe**, díjszedő platform *vagy*
  Stripe. Indok: direct charge-nál a visszatérítés közvetlenül a connected
  account egyenlegét csökkenti, és ha a platform felel, a Stripe tartalékot
  tart vissza a platform egyenlegéből.
  Forrás: <https://docs.stripe.com/connect/integration-recommendations>
- A Stripe Connect árazási oldal szerint ha a Stripe közvetlenül a connected
  accountoknak számláz („Stripe handles pricing for your users”), **a
  platformnak nincs díja**; a másik modellben 600 Ft / aktív fiók / hó és
  0,25% + 100 Ft / kifizetés. Az oldal HUF-ban mutatja az árakat (ebből
  következtetünk, hogy HU platform Connectje támogatott — az owner szerint a
  platformfiókon a Connect már be van kapcsolva).
  Forrás: <https://stripe.com/connect/pricing>

**Javaslat:** Accounts v2, `configuration.merchant` (card_payments
capability), `dashboard: "full"`, `fees_collector: "stripe"`,
`losses_collector: "stripe"`. Ez a régi Standard megfelelője: a felhasználó
saját, teljes Stripe-fiókot kap (vagy a meglévő adatait újrahasznosítja
„networked onboarding”-gal), ő a merchant of record, ő fizeti a Stripe-díjat,
ő kezeli a visszatérítést és a vitát a saját Dashboardján, és az InvoHubnak
nincs negatív-egyenleg kockázata.

- **UNVERIFIED:** az Accounts v2 GA-e. A hosted-onboarding v2 példák
  `Stripe-Version: 2026-11-18.preview` fejlécet használnak, a direct-charges
  oldal v2 branding példája `2026-01-28.clover`-t. PR1 előtt sandboxban
  ellenőrizni; ha preview-only, akkor **v1 Accounts + controller
  properties** ugyanezzel a konfigurációval
  (<https://docs.stripe.com/connect/migrate-to-controller-properties>).
- Meglévő Stripe-fiók **OAuth-os** bekötése csak v1-gyel megy (a v2
  korlátai között szerepel). Forrás:
  <https://docs.stripe.com/connect/accounts-v2/saas-platform-payments-billing>.
  PR1-ben nem kell: a networked onboarding a meglévő fiók adatait átveszi.

### 1.2 Onboarding: Account Links (Stripe-hosted)

- Fiók létrehozása `POST /v2/core/accounts` (merchant configuration,
  responsibilities, dashboard), majd `POST /v2/core/account_links`
  `use_case.type = "account_onboarding"`, `refresh_url`, `return_url`,
  `collection_options.fields = "currently_due" | "eventually_due"`.
- Az Account Link URL **egyszer használható, pár perc alatt lejár**; ha már
  meglátogatták / lejárt / egy üzenetküldő előnézete megnyitotta, a Stripe a
  `refresh_url`-re irányít, ami új linket generál. **Ne küldjük e-mailben**,
  csak a bejelentkezett felhasználónak az appban.
- A `return_url` **nem jelenti, hogy kész** az onboarding: vissza kell
  kérni a fiókot és megnézni a `requirements`-et, vagy a
  `v2.core.account[requirements].updated` eseményt figyelni.
- Csak böngészőben fut (embedded webview-ban nem) — mobilon rendszerböngésző.
- Live módban a return/refresh URL csak HTTPS lehet.
  Forrás: <https://docs.stripe.com/connect/hosted-onboarding.md?accounts-namespace=v2>
- Express fiók HU-ban elérhető országként szerepel (a lista tartalmazza a
  `HU`-t). Forrás: <https://docs.stripe.com/connect/accounts>

### 1.3 Fizetés: Checkout Session direct charge-ként, kattintáskor

- Direct charge = `Stripe-Account: acct_…` fejléccel létrehozott Checkout
  Session; a charge a connected accounton jön létre, a Checkout a connected
  account brandingjét használja. A Stripe kifejezetten SaaS platformokhoz
  ajánlja, és azt is, hogy a connected accountnak full Dashboardja legyen.
  Forrás: <https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted>
- A PaymentIntent/Charge a connected accounton él; a platform csak
  `Stripe-Account` fejléccel látja. Uo.
- Checkout Session `expires_at`: **30 perc – 24 óra**, alapértelmezés 24 óra.
  `client_reference_id` max 200 karakter, `metadata` használható, `locale`
  támogatja a `hu`-t. Forrás: <https://docs.stripe.com/api/checkout/sessions/create>

**Döntés: Checkout Session, nem Payment Link.** A számla fizetési oldala
hetekig él, a Checkout Session legfeljebb 24 óráig — ezért a sessiont
**akkor hozzuk létre, amikor a fizető a „Fizetés kártyával” gombra kattint**
(és egy még nyitott, azonos összegű sessiont újrahasznosítunk). A Stripe
Payment Link többször fizethető objektum; a dupla fizetés kockázata miatt
nem használjuk. (Hogy a Payment Link egyszeri használatra korlátozható-e:
**UNVERIFIED**, nem is kell.)

Session paraméterek (direct charge, `Stripe-Account: <connection.externalAccountId>`):

```
mode=payment
line_items[0][price_data][currency]=<invoice.currency lower>
line_items[0][price_data][unit_amount]=<outstandingMinor>
line_items[0][price_data][product_data][name]="Számla <invoiceNumber>"
line_items[0][quantity]=1
client_reference_id=<payment_attempt.id>
metadata[invohub_invoice_id]=<invoice.id>
metadata[invohub_attempt_id]=<payment_attempt.id>
payment_intent_data[metadata][…]=ugyanez
customer_email=<buyer e-mail, ha van>
locale=<invoice.language→hu|en|…>
expires_at=now+1h
success_url=https://app.invohub.hu/pay/<token>?status=success
cancel_url=https://app.invohub.hu/pay/<token>
(application_fee_amount NINCS — lásd 1.5)
```

Idempotency-Key: `attempt:<payment_attempt.id>` (a meglévő
`stripe-client.ts` már támogat `idempotencyKey` opciót).

### 1.4 HUF szabályok

- A Stripe API minden összeget **minor unitban** vár; a HUF **nem**
  zero-decimal a terhelésnél: 1 000 Ft = `100000`. Kifizetésnél viszont a HUF
  zero-decimalként viselkedik: **kézi HUF payout összegének 100-zal
  oszthatónak kell lennie** (azaz egész forint). Minket ez nem érint (a
  payoutot a felhasználó Stripe-fiókja automatikusan intézi), de a
  terhelés összegét is **egész forintra** kerekített számlaösszegből
  képezzük (a magyar számla végösszege úgyis egész forint).
- **Minimum terhelés: 175,00 HUF** (és 0,50 EUR). Ennél kisebb hátralékra a
  kártyás opciót elrejtjük.
- HU-ban elfogadott kártyák: Visa, Mastercard, American Express, JCB, China
  UnionPay, debit kártyák.
  Forrás: <https://docs.stripe.com/currencies>

### 1.5 Alkalmazási díj (application fee) — opciók, alapértelmezés: nincs

- `payment_intent_data[application_fee_amount]`: pozitív és kisebb a
  terhelésnél; az application fee-re nincs további Stripe-díj;
  `fees_collector=stripe` mellett csak a *saját* díjunkat kell beleírni, a
  Stripe a sajátját külön vonja. Visszatérítéskor az application fee **nem
  térül vissza automatikusan** (`refund_application_fee=true` kell).
  Forrás: <https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted>,
  <https://docs.stripe.com/connect/accounts-v2/connected-account-configuration>

Opciók az ownernek:
1. **Nincs díj** (alapértelmezés): a funkció az előfizetés része. Egyszerű,
   és jogilag is a legtisztább (az InvoHub semmilyen összeget nem kap a
   fizetésből).
2. **Kis %-os díj** (pl. 0,5%) csak az ingyenes csomagon. Ehhez az
   InvoHubnak az application fee-ről **számlát kell kiállítania** a
   felhasználónak (magyar ÁFA-kérdés — adó-szakértő), és a visszatérítési
   logikát is meg kell írni.
3. **Fix díj / tranzakció.** Mint 2., csak fix összeg.

A 2–3. opció adó/jogi sign-off nélkül nem élesedhet.

### 1.6 Webhookok connected accountokhoz

- Direct charge esetén a payment, refund és dispute **a connected accounton**
  él, így az eseményeik a **„Connected accounts” scope-ban** érkeznek
  (API-ból `connect=true` webhook endpoint). Ajánlott események:
  `payment_intent.succeeded`, `payment_intent.payment_failed`,
  `charge.refunded`, `refund.failed`, `charge.dispute.created|updated|closed`,
  `payout.failed`. A v2 fiók-események (`v2.core.account.updated`,
  `…[configuration.merchant].capability_status_updated`,
  `v2.core.account[requirements].updated`) a **„Your account”** scope-ban
  jönnek, **thin event**-ként, `related_object.id` = account id.
- Sandboxhoz külön webhook endpoint kell; a production Connect webhook live
  és test eseményt is kaphat → **`livemode`-ot ellenőrizni kell**.
- Aláírás-ellenőrzés kötelező.
  Forrás: <https://docs.stripe.com/connect/webhooks.md?accounts-namespace=v2>
- Checkout-specifikus események: `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`,
  `checkout.session.async_payment_failed`; ne a kliens redirectre hagyatkozzunk.
  Forrás: <https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted>
- A v1 snapshot eseményeknél az esemény `account` mezője azonosítja a
  connected accountot (régóta dokumentált v1 viselkedés; a v2 oldalon a
  `related_object` szerepel) — **UNVERIFIED** a mai v1 Connect webhook
  oldalról, PR1-ben a sandbox eseményen ellenőrizni.

### 1.7 Fizetési módok HU fizetőnek (Checkout)

Stripe payment-method-support tábla (HU számára releváns sorok):

| Mód | Pénznem | Connect + Checkout |
|---|---|---|
| Kártya | HUF, EUR, … | ✓ |
| Apple Pay / Google Pay | „most currencies” | ✓ (Checkout) |
| Link | „most currencies”, HU szerepel | ✓ |
| Revolut Pay | EUR, GBP, RON, **HUF**, PLN, DKK; HU merchant | ✓ |
| Pay by Bank | EUR, GBP (fizető FI/IE/GB) | HU fizetőnek nem |

Forrás: <https://docs.stripe.com/payments/payment-methods/payment-method-support>

Dinamikus fizetési módokat használunk (nem adunk `payment_method_types`-t);
a felhasználó a saját Stripe Dashboardján kapcsolja őket. Érdekesség: a
**Revolut Pay Stripe-on keresztül** HUF-ban is elérhető, ami a Revolut-
igény egy részét a saját Revolut-bekötés nélkül is lefedi.

---

## 2. Kutatás — Revolut Merchant API

- **Hitelesítés:** szerveroldali **Secret API key** (Bearer); a frontend nem
  láthatja. Fejléc: `Revolut-Api-Version` (a jelenlegi OpenAPI spec verziója
  `2026-10-06`). Szerverek: `https://merchant.revolut.com`, sandbox:
  `https://sandbox-merchant.revolut.com`.
  Forrás: <https://developer.revolut.com/docs/api/merchant.yaml>,
  <https://developer.revolut.com/docs/guides/merchant/accept-payments/online-payments/hosted-checkout-page/api.md>
- **Order → checkout_url:** a „Create an order” végpont `amount` (legkisebb
  egységben) + `currency` (ISO 4217) mezőt vár, opcionális `redirect_url`,
  `description`, `customer.email`, `merchant_order_data.reference`; a válasz
  `id`-t és **`checkout_url`**-t ad. A teljesítéshez webhook kell, nem
  redirect. Uo.
- **Webhook események:** `ORDER_COMPLETED`, `ORDER_AUTHORISED`,
  `ORDER_CANCELLED` (és mások); webhook regisztráció API-n.
  Forrás: <https://developer.revolut.com/docs/merchant/create-webhook> (kereső-
  kivonat alapján; az oldal 403-at adott a fetchre)
- **Aláírás:** `Revolut-Signature` fejléc, `v1=<hex>` (rotáció alatt több
  érték vesszővel), HMAC-SHA256 a `wsk_…` signing secrettel, aláírt string:
  `v1.<Revolut-Request-Timestamp>.<raw body>`; időbélyeg tolerancia 5 perc
  (ms-ban). Forrás: <https://developer.revolut.com/docs/guides/merchant/monitor-and-observe/webhooks/verify-the-payload-signature>
  — az oldal fetchre 403-at adott; a részletek kereső-kivonatból és a
  Hookdeck leírásából (<https://hookdeck.com/webhooks/platforms/guide-to-revolut-webhooks-features-and-best-practices>)
  származnak → **UNVERIFIED** amíg PR2-ben sandbox webhookon nem teszteljük.
- **HUF:** a Revolut súgó szerint kártya, Apple Pay, Google Pay és Revolut
  Pay HUF-ban elfogadható; minden pénznemhez külön merchant „Pocket”.
  Forrás: <https://help.revolut.com/business/help/merchant-accounts/payments/in-which-currencies-can-i-accept-payments/>
  (kereső-kivonat) → **UNVERIFIED** elsődleges oldalról. A közzétett
  OpenAPI példák csak EUR/GBP-t mutatnak.
- **Platform-onboarding (OAuth/partner):** a Revolut e-kereskedelmi
  pluginoknál (WooCommerce, Shopify…) létezik OAuth-os bekötés („Revolut
  Business hitelesítő adataiddal”), de **harmadik fél platform számára
  nyilvános OAuth/partner-programot nem találtunk**. Forrás:
  <https://developer.revolut.com/docs/guides/accept-payments/get-started/apply-for-a-merchant-account>
  (kereső-kivonat). **UNVERIFIED** — a Revolut partnercsapattól írásban kell
  megkérdezni.
- **Előfeltétel:** Revolut Business fiók + jóváhagyott Merchant (al)fiók; a
  kulcs csak jóváhagyás után generálható; sandbox külön kulcs. Uo.

**Következmény:** PR2-ben a felhasználó **beilleszti a saját Merchant API
Secret keyét** (Revolut Business → Merchant → API). Mi titkosítva tároljuk,
egy validáló hívással ellenőrizzük, és a kulcsával **mi regisztráljuk a
webhookot** a `https://app.invohub.hu/api/payments/revolut/webhook/<connectionId>`
címre; a visszakapott signing secretet szintén titkosítva tároljuk.

---

## 3. Kutatás — Wise

- **Wise Business payment link** létezik, de **dashboard-funkció**: egyszer
  használatos (1 fizetés, 30 napig érvényes) vagy újrahasználható link;
  fizetési módok: Pay with Wise, banki átutalás, kártya (kártyánál %-os díj).
  Feltétel: legalább egy nyitott „account details”. API-t vagy webhookot a
  linkekhez az oldal nem említ.
  Forrás: <https://wise.com/help/articles/4qr3kkvIQlHNiD8BegEB4u/getting-paid-to-your-wise-business-by-payment-link>
- **Kártyás fogadás új Wise Business ügyfeleknek** egyes források szerint
  jelenleg nem elérhető; régiónként eltér → **UNVERIFIED**.
  Forrás: <https://wise.com/help/articles/2ns36RddtM1kAb5vbWxGMx/getting-paid-to-your-wise-business-by-card-apple-pay-or-google-pay>
  (kereső-kivonat)
- **Wise API:** a fejlesztői dokumentáció (docs.wise.com, `llms.txt`
  tartalomjegyzék) **nem tartalmaz** payment link / payment request /
  acquiring végpontot; van balance, account details, `balances#update`
  webhook (credit tranzakció, `amount`, `currency`, `transfer_reference`).
  Forrás: <https://docs.wise.com/llms.txt>,
  <https://docs.wise.com/guides/product/accounts/mca-webhooks.md>
- **Personal API token**: a saját fiók tulajdonosának automatizálásra;
  korlátozott végpontkör (quote, recipient, transfer); balance statement és
  funding API csak US/CA/AU/NZ/SG/MY fiókokra; bővebb hozzáféréshez
  partnerszerződés kell. Forrás:
  <https://docs.wise.com/guides/developer/auth-and-security/personal-api-token.md>

**Mi lehetséges és mi nem:**

| Lehetséges | Nem lehetséges (amit találtunk) |
|---|---|
| A felhasználó beilleszti a **saját Wise payment linkjét** (pl. reusable link) → a fizetési oldalon gombként jelenik meg | Számlánként, API-n generált Wise payment link |
| A fizetési oldal mutatja a **Wise számlaszámot / IBAN-t** + QR-t (4. pont) | Automatikus „fizetve” jelzés Wise-tól (nincs nekünk használható webhook; a `balances#update` partner-/OAuth-hozzáféréshez kötött, **UNVERIFIED** hogy personal tokennel elérhető-e) |
| A beérkezést a **meglévő Wise CSV/camt.053 bankkivonat-importtal** párosítjuk (2. fázis) | Personal token kérése a felhasználótól — **nem tesszük**: transfert indító jogot adna, és nem a mi célunkat szolgálja |

**Javaslat (PR3):** a Wise „kapu” valójában két egyszerű dolog:
(a) **„Wise fizetési link”** típusú kapcsolat: egy felhasználó által megadott
URL (host-allowlist: `wise.com`, csak `https://`), amelyet a fizetési oldal
külső linkként mutat, **nincs automatikus fizetve-jelzés**; (b) a Wise
számlaszám a banki átutalás (4. pont) egyik forrásszámlájaként. A
reusable linknél a fizető írhatja be az összeget? → **UNVERIFIED**; a
fizetési oldal ezért mindig kiírja a pontos összeget és a közleményt.

---

## 4. Kutatás — Banki átutalás QR-kóddal (nincs kapu, nincs díj)

### 4.1 MNB QR-kód (HUF, azonnali átutalás)

- **Szabvány:** MNB „QR-kód útmutató” (az Azonnali Fizetési Rendszerhez),
  **QR-kód verzió `001`**, kelt 2019-07-12.
  Forrás: <https://www.mnb.hu/letoltes/qr-kod-utmutato-20190712-en.pdf>,
  áttekintő: <https://www.mnb.hu/en/payments/instantpayments/guidelines>.
  **Megjegyzés:** az mnb.hu 2026-12-05-én fetchre nem válaszolt; a mezőlista
  az alábbi MIT licencű, 2026-10-ben is karbantartott implementációból
  (amely az MNB 2019-07-12-i útmutatót hivatkozza) és kereső-kivonatból
  származik → a kötelező/opcionális jelölés **UNVERIFIED** az eredeti PDF-ből;
  PR1 előtt a PDF 2. táblázatát kézzel ellenőrizni, és megnézni, hogy van-e
  2019 utáni (qvik-korszakos) verzió.
  Implementáció: <https://github.com/hubipe/QrPaymentHU> (`src/QrPayment.php`)
- **Formátum (v001):** 17 mező, **minden mező után LF** (az utolsó után is,
  17 LF), UTF-8, **max. 345 bájt**. Azonosító: `HCT` (a kedvezményezett
  generálja, a fizető átutalást indít) vagy `RTP` (fizetési kérelem). A
  `HCT`-t kell használnunk.

| # | Mező | Formátum / hossz (implementáció szerint) |
|---|---|---|
| 1 | ID code | `HCT` |
| 2 | Verzió | `001` |
| 3 | Karakterkészlet | `1` (UTF-8) |
| 4 | Kedvezményezett BIC | 8–11 karakter, **kötelező** |
| 5 | Kedvezményezett neve | max 70, **kötelező** |
| 6 | Kedvezményezett IBAN | HU IBAN (28) |
| 7 | Összeg | `HUF` + max 12 számjegy, egész forint (pl. `HUF53250`); üres, ha nincs |
| 8 | Érvényesség | `YYYYMMDDhhmmss+<óra-offset>` Europe/Budapest (pl. `20261231235959+1`) |
| 9 | Fizetési helyzet azonosító | 4 karakter, opcionális |
| 10 | Közlemény | max 70 |
| 11 | Shop id | max 35 |
| 12 | Merchant device id | max 35 |
| 13 | Receipt id | max 35 |
| 14 | Payer id | max 35 |
| 15 | Payee internal id | max 35 |
| 16 | Loyalty id | max 35 |
| 17 | NAV ellenőrző kód | max 35 |

- **Csak HUF.** Az implementáció más pénznemet elutasít.
- **Bankalkalmazások támogatása:** 2024. szeptember 1-től az MNB „qvik”
  néven bevezette a QR-kódos, NFC-s, deeplinkes azonnali fizetést és a
  fizetési kérelmet; a hvg szerint minden hazai bank appjának kezelnie kell a
  qvik tranzakciókat, a fizetőnek ingyenes; a Revolut kimarad, mert nem a
  GIRO-n keresztül megy.
  Forrás: <https://hvg.hu/gazdasag/20240902_qvik-MNB-fizetes-azonnali-atulalas-vasarlap-keszpenzmentes-ebx>.
  **UNVERIFIED:** hogy a qvik-kötelezettség a *számlán nyomtatott* HCT QR
  (v001) beolvasására is vonatkozik-e, és pontosan mely bankappok olvassák
  be. A banklistát PR1 QA-ban 3–4 nagy bankappal (OTP, K&H, MBH, Erste,
  Raiffeisen) kézzel teszteljük.
- **BIC:** a QR-hez kötelező. A cégadatokban ma csak `company.bankAccount`
  (szabad szöveg) van. PR1: HU számlaszámból (3×8 vagy 2×8 jegy) IBAN-t
  számolunk (HU + mod-97 ellenőrző + 24 jegy), a BIC-et pedig a felhasználó
  adja meg (előtöltés a bankkód → BIC táblából később; a tábla forrása MNB
  irányítókód-lista — **UNVERIFIED**, nem néztük meg).

### 4.2 EPC QR (EUR, SEPA átutalás)

- **Szabvány:** EPC069-12 „Quick Response Code – Guidelines to Enable the
  Data Capture for the Initiation of a SEPA Credit Transfer”, **Version 3.0,
  2022-09-13**. Forrás:
  <https://europeanpaymentscouncil.eu/sites/default/files/kb/file/2022-09/EPC069-12%20v3.0%20Quick%20Response%20Code%20-%20Guidelines%20to%20Enable%20the%20Data%20Capture%20for%20the%20Initiation%20of%20an%20SCT_0.pdf>
  (Febelfin hivatkozik 2026-02-01-től hatályos EPC-szabályokra — újabb
  verzió létezése **UNVERIFIED**.)
- QR hibajavítás **M**, max QR verzió 13, **max 331 bájt**; elválasztó LF
  vagy CRLF; az utolsó kitöltött elem után nincs elválasztó.

| Mező | Kötelező | Max | Érték |
|---|---|---|---|
| Service tag | M | 3 | `BCD` |
| Verzió | M | 3 | `002` (V2: BIC EGT-n belül opcionális) |
| Karakterkészlet | M | 1 | `1` = UTF-8 |
| Azonosító | M | 3 | `SCT` |
| BIC | V2: O/M | 11 | üres vagy BIC |
| Kedvezményezett neve | M | 70 | |
| IBAN | M | 34 | csak IBAN |
| Összeg | O | 12 | `EUR` + összeg, 0.01–999999999.99 (pl. `EUR12.3`) |
| Purpose | O | 4 | üres |
| Strukturált közlemény (RF) | O {Or} | 35 | üres |
| Szöveges közlemény | O {Or} | 140 | `<számlaszám>` |
| Kedvezményezett → fizető info | O | 70 | üres |

- **Csak EUR** (a mező „Amount … in euro”). Az útmutató szerint informatív,
  a PSP-k számára opcionális — vagyis nem minden bankapp olvassa be.
- Az EPC kifejezetten olyan esetre szánja, ahol **a QR adatai sima szövegként
  is látszanak** (pl. számlán) — ezt be is tartjuk: a QR mellett mindig
  kiírjuk a kedvezményezettet, IBAN-t, összeget, közleményt.

### 4.3 Egyéb pénznem

USD/GBP/stb. számlán nincs szabványos QR; a fizetési oldal csak a banki
adatokat mutatja (és a kártyás kaput, ha a Stripe-ban az adott pénznem
engedélyezett).

---

## 5. Kutatás — SimplePay és Barion (később)

- **SimplePay** (OTP csoport, SimplePay Zrt.): online regisztráció →
  ajánlat → e-mailes szerződés; a SimplePay a szerződés előtt
  kockázatkezelési bevizsgálást végez (~2–3 munkanap). Kamarai akció:
  0 Ft csatlakozási és havidíj 2026-12-31-ig, utána 5 000 Ft/hó, 0,85%
  kereskedői díj (promóció, nem általános ár).
  Források: <https://www.otpbank.hu/portal/hu/Kartyaelfogadas/Simplepay>,
  <https://mkvk.hu/hu/letolthetoanyagok/kedvezmenyek/simplepay_online_tajekoztato_2026>.
  Platform/sub-merchant (alkereskedő) onboarding konstrukciót **nem
  találtunk** → **UNVERIFIED**; minden felhasználónak saját SimplePay
  szerződés + saját merchant kulcs kellene (Revolut-szerű „kulcs beillesztés”).
- **Barion:** a „Barion Bridge” platformoknak (marketplace, SaaS webshop
  szolgáltató) szól, facilitated és split payment modellel; +0,50% díj
  (a német árlista szerint három vagy több fél esetén); a Bridge fizetés alapból tiltott, shoponként
  engedélyezhető. Források: <https://www.barion.com/en/business/barion-bridge>,
  <https://barion.com/de/prices-and-conditions>, <https://docs.barion.com/Marketplace>
  (kereső-kivonat; a docs oldal fetchre 403). A Bridge-ben a pénz **a
  platform shopján keresztül** folyik → nálunk ez pénzkezelés lenne, tehát
  **nem** ezt használnánk, hanem minden felhasználó saját Barion shopját és
  POSKey-ét (kulcs beillesztés). Sub-merchant onboarding API-t nem találtunk →
  **UNVERIFIED**.

Mindkettő a PR-terv „később” sávjába kerül; a meglévő `barion.ts` stubot a
kapcsolat-alapú modellre írjuk át, de `availability` szerint tiltva marad.

---

## 6. Tervezés — adatmodell (csak additív)

Minden új tábla/oszlop additív (CLAUDE.md: `db:push` csak additív
változással). Implementer csak `db/schema.ts` + `drizzle-kit generate`.

### 6.1 `payment_gateway_connection`

Egy cég (számlázófiók) egy bekötött kapuja.

| Oszlop | Típus | Megjegyzés |
|---|---|---|
| `id` | text pk | `createId()` |
| `userId` | text fk user | tulajdonos (auth scope) |
| `companyId` | text fk company | a kapu cégenként |
| `provider` | text | `stripe \| revolut \| wise_link \| simplepay \| barion` |
| `status` | text | `pending \| active \| restricted \| disconnected` |
| `mode` | text | `test \| live` |
| `displayName` | text | a felhasználó címkéje (pl. „Revolut EUR”) |
| `externalAccountId` | text null | Stripe `acct_…`; Revolut merchant id ha van |
| `credentialsEncrypted` | text null | Revolut/SimplePay/Barion secret, `gcm2` formátum |
| `webhookSecretEncrypted` | text null | Revolut `wsk_…` |
| `webhookExternalId` | text null | szolgáltatónál regisztrált webhook id |
| `publicUrl` | text null | csak `wise_link`: validált https URL |
| `capabilities` | jsonb null | pl. `{ card_payments: "active", currencies: ["huf","eur"] }` |
| `lastCheckedAt` | timestamp null | |
| `createdAt`, `updatedAt`, `disconnectedAt` | timestamp | |

Indexek: `(companyId)`, unique `(provider, externalAccountId)` ahol nem null.
A titkosításhoz a `lib/nav/credentials.ts` mintáját **általánosítjuk**
`lib/crypto/secret-box.ts`-be (saját env kulcs: `PAYMENT_CREDENTIALS_KEY`
+ `_KEY_ID` + `_PREVIOUS_KEYS`), hogy egy NAV-kulcs rotáció ne érintse a
fizetési kulcsokat. Az API soha nem adja vissza a titkot (maszk, mint
`NAV_SECRET_MASK`).

### 6.2 Banki adatok a QR-hez

`company` additív oszlopok: `iban` (text null), `bic` (text null),
`bankAccountHolderName` (text null). Több számla (HUF + EUR + Wise) esetére:
`company_bank_account` tábla (`companyId`, `currency`, `iban`, `bic`,
`holderName`, `label`, `isDefault`) — PR1-ben elég a fő HUF számla + egy
opcionális EUR IBAN; a tábla PR3-ban (Wise) jön.

### 6.3 `invoice_payment_page`

| Oszlop | Típus | Megjegyzés |
|---|---|---|
| `id` | text pk | |
| `userId`, `companyId`, `invoiceId` | fk | unique `(invoiceId)` ahol `status in (open, paid)` |
| `tokenHash` | text unique | `sha256(token)` — lookup ezzel |
| `tokenEncrypted` | text | a link újraküldéséhez (e-mail, PDF újragenerálás) |
| `status` | text | `open \| paid \| closed \| cancelled \| needs_review` |
| `offeredMethods` | jsonb | `[{ kind: "gateway", connectionId }, { kind: "bank_transfer", currency }]` — kiállításkori snapshot |
| `currency` | text | számla pénzneme (snapshot) |
| `createdAt`, `closedAt` | timestamp | |
| `closedReason` | text null | `storno \| modified \| manual \| paid` |

A token: 32 véletlen bájt, base64url (43 karakter) — `crypto.randomBytes`.
Az összeget **nem** snapshotoljuk: minden megnyitáskor a számla aktuális
hátralékából számoljuk (`total - paidAmount`).

### 6.4 `payment_attempt`

Egy indított szolgáltatói fizetés (Stripe Checkout Session, Revolut order).

| Oszlop | Típus | Megjegyzés |
|---|---|---|
| `id` | text pk | ez megy `client_reference_id`/`merchant_order_data.reference`-be |
| `pageId`, `invoiceId`, `userId`, `connectionId` | fk | |
| `provider` | text | |
| `externalId` | text null | `cs_…` / Revolut order id; unique `(provider, externalId)` |
| `externalPaymentId` | text null | `pi_…` |
| `amountMinor` | bigint | a létrehozáskori hátralék minor unitban |
| `currency` | text | |
| `status` | text | `created \| pending \| succeeded \| failed \| expired \| refunded \| disputed \| needs_review` |
| `reviewReason` | text null | `amount_mismatch \| currency_mismatch \| invoice_not_open \| duplicate` |
| `checkoutUrl` | text null | újrahasznosításhoz, amíg nem járt le |
| `expiresAt` | timestamp null | |
| `createdAt`, `updatedAt` | timestamp | |

### 6.5 `payment_provider_event` (idempotencia + audit)

A `stripe_event` mintája, de szolgáltató-független és append-only audit:
`(provider, eventId)` pk, `type`, `externalAccountId`, `connectionId`,
`livemode`, `processedAt` (claim), `completedAt`, `result`
(`processed \| ignored \| duplicate \| review`), `attemptId` null. A
claim/complete/release + 5 perces stale-claim logika a `lib/billing/store.ts`
mintáját követi. (Nem a meglévő `stripe_event`-be írunk: az a SaaS
előfizetésé, és külön webhook secrettel jön.)

### 6.6 Invoice

Új oszlop nem kell; a `paymentLink` oszlop a fizetési oldal URL-jét kapja
(`https://app.invohub.hu/pay/<token>`), így az e-mail `{{paymentLink}}`
placeholder és a reminderek változtatás nélkül működnek.

---

## 7. Tervezés — felületek és folyamatok

### 7.1 Beállítások → Fizetési kapuk (`/settings/payments`)

- Új Settings-sor „Fizetési kapuk” (`routes.settingsPayments`,
  `lib/settings-navigation.ts` + teszt). Desktopon kártyalista, mobilon lista.
  UI a Claude Design canvason rajzolva, Dóri 2026-11 baseline szerint.
- **Stripe kártya:** „Stripe-fiók összekapcsolása” → `POST
  /api/payments/connections/stripe` (requireSession) létrehozza a v2 Accountot
  (prefill: cégnév, e-mail, ország HU, `defaults.currency` = cég
  alapértelmezett pénzneme), majd Account Linket ad → redirect. `return_url`
  = `/settings/payments?stripe=return`, `refresh_url` = `/api/payments/
  connections/stripe/refresh` (új linket generál és redirectel, csak
  session-nel). Visszatéréskor és a képernyő minden betöltésekor lekérjük az
  account állapotát → `pending | active | restricted`. Hiányzó adatnál
  „Onboarding folytatása” gomb.
- **Revolut kártya (PR2):** mező a Secret keyhez (+ sandbox/éles kapcsoló),
  „Mentés és ellenőrzés”. Szerver: egy olvasó hívás a kulccsal (pl. order
  lista limit=1 — pontos végpont **UNVERIFIED**), webhook regisztráció,
  titkosított tárolás. A kulcs soha nem jön vissza a kliensre.
- **Wise kártya (PR3):** „Wise fizetési link” URL mező + Wise IBAN.
- **Banki átutalás kártya:** IBAN, BIC, kedvezményezett neve (cégadatból
  előtöltve) — ez minden csomagban ingyenes, kapu nélkül.
- Lecsatolás: `status = disconnected`; Stripe-nál **nem** töröljük a
  connected accountot (az a felhasználó fiókja), csak mi nem használjuk többé;
  Revolutnál töröljük a webhookot és a kulcsot.

### 7.2 Composer: kínált fizetési módok kiállításkor

- A kiállítás (issue) lépésben új blokk: „Online fizetés” jelölőnégyzetek a
  cég **aktív** kapcsolataiból, amelyek a számla pénznemét támogatják +
  „Banki átutalás QR-kóddal” (alapból bekapcsolva, ha van IBAN). Az utoljára
  használt választás a cég alapértelmezése lesz (`company` jsonb
  `defaultOfferedPaymentMethods`, additív).
- Díjbekérőn (`documentType = proforma`) is kínálható — **owner-kérdés**
  (a díjbekérő fizetése után számla kell, lásd a meglévő díjbekérő→számla
  flow-t).
- Sztornó és helyesbítő dokumentumhoz **nem** generálunk fizetési oldalt.
- Kiállításkor, ha legalább egy mód ki van választva: `invoice_payment_page`
  sor + token, `invoice.paymentLink` = oldal URL. Ugyanabban a tranzakcióban,
  ami a számlaszámot adja? **Nem** — a számlaszám-tranzakciót nem bővítjük;
  az oldal a sikeres kiállítás után jön létre (hibánál a számla részletei
  oldalon „Fizetési oldal létrehozása” gomb).
- **NAV `paymentMethod`:** a számla fizetési módja (pl. `transfer`) nem
  változik attól, hogy online is fizethető. Ha a vevő kártyával fizet egy
  „átutalás” módú számlát, kell-e bármi NAV-oldali teendő? Meggyőződésünk
  szerint nem (a fizetési mód a számla adata, nem a teljesítésé), de ez
  **UNVERIFIED, adó-szakértői sign-off kell** (lásd 12. kérdés).

### 7.3 Nyilvános fizetési oldal `/pay/<token>`

- Route: `app/pay/[token].tsx` (az `(app)` csoporton kívül, mint
  `app/receipts/view.tsx`, `PublicPage` layout). Adat:
  `GET /api/pay/[token]` (nincs session).
- **Megjelenít:** kiállító neve és adószáma, számlaszám, kiállítás és
  fizetési határidő, végösszeg, eddig fizetve, **hátralék**, pénznem,
  „PDF letöltése” (`GET /api/pay/[token]/pdf`), és a kínált módok gombjai.
  **Nem** mutat: tételsorokat (a PDF-ben benne vannak), a vevő címét/
  adószámát a HTML-ben, más számlát, a kiállító e-mailjét/telefonját csak ha
  a PDF-en is rajta van.
- **Állapotok:** `open` → gombok; `paid` → „Ez a számla ki van fizetve
  (dátum)”; `cancelled` (sztornó) → „A számlát érvénytelenítették, ne
  fizess; keresd a kiállítót”; `closed`/`needs_review` → „Az online fizetés
  szünetel, keresd a kiállítót”; ismeretlen token → általános 404 (nem
  különböztetjük meg a lejártat a nem létezőtől).
- **Kártyás gomb:** `POST /api/pay/[token]/checkout { method:
  connectionId }` → szerver újraszámolja a hátralékot, ellenőrzi, hogy a
  kapcsolat aktív és szerepel az `offeredMethods`-ban, újrahasznosít egy még
  nyitott, azonos összegű attemptet, vagy újat hoz létre → `{ redirectUrl }`.
  A kliens csak a gateway által adott, ismert hostra redirectel
  (`checkout.stripe.com`, `checkout.revolut.com` — allowlist).
- **Success URL** (`?status=success`) csak „Köszönjük, a fizetés
  feldolgozás alatt” üzenetet ad; **a státuszt kizárólag webhook állítja**.
- **QR blokk:** HUF → MNB HCT QR, EUR → EPC QR, alatta szövegesen
  kedvezményezett, IBAN, BIC, összeg, közlemény = számlaszám. A QR a
  **hátralékkal** készül, nem a végösszeggel.
- Nyelv: a számla `language` mezője, váltható (hu/en). i18n kulcsok
  `pay.*` mindkét locale-ban.
- `noindex` meta + `robots.txt` kizárás a `/pay/` útvonalra.

### 7.4 E-mail és PDF

- E-mail: a `{{paymentLink}}` placeholder már létezik; ha van fizetési
  oldal, a „Fizetés” gomb erre mutat, egyébként a blokk elmarad (a mai
  `paymentLink: ""` esetek maradnak).
- PDF: ha van fizetési oldal, a láblécben vagy a fizetési adatok mellett
  **„Fizetés online” QR** (a `/pay/<token>` URL-lel) + rövid URL szöveg.
  Ha nincs oldal, de van IBAN: **MNB/EPC átutalási QR** közvetlenül a PDF-en
  (a hátralékkal = kiállításkor a végösszeg). A PDF template snapshot
  (`pdfTemplateSnapshot`) logikáját nem érinti; a QR a számla adataiból
  renderelődik. Egy PDF-en **egy** QR legyen (vagy a fizetési oldal, vagy az
  átutalási QR), a félreolvasás elkerülésére — owner-kérdés, melyik.

### 7.5 Webhook → fizetettnek jelölés

Endpointok (session nélkül, aláírás az egyetlen hitelesítés):

- `POST /api/payments/stripe/webhook` — Connect scope (`connect=true`),
  `STRIPE_CONNECT_WEBHOOK_SECRET` (külön a billing `STRIPE_WEBHOOK_SECRET`-től).
  Kezelt: `checkout.session.completed` (csak ha `payment_status=paid`),
  `checkout.session.async_payment_succeeded|failed`,
  `checkout.session.expired`, `charge.refunded`,
  `charge.dispute.created|closed`. Minden más: `ignored`.
- `POST /api/payments/stripe/account-events` — v2 thin eventek
  (`v2.core.account[requirements].updated`, capability status) a connection
  státuszához; a thin eventből az accountot újra lekérjük. (PR1-ben
  elhagyható: a Settings képernyő betöltéskor frissít.)
- `POST /api/payments/revolut/webhook/[connectionId]` (PR2) — a path-ból
  tudjuk, melyik secrettel ellenőrizzünk; aláírás előtt semmit nem írunk.

Feldolgozás (közös `lib/payments/apply-gateway-payment.ts`, tiszta döntés +
egy DB-tranzakció, a `lib/bank/reconcile.ts` mintájára):

1. Aláírás-ellenőrzés raw bodyn (Stripe SDK `constructEvent`; Revolut
   saját HMAC, konstans idejű összehasonlítás, 5 perc tolerancia).
2. `livemode` ↔ `connection.mode` egyezés; az esemény `account`-ja ↔ a
   kapcsolat `externalAccountId`-je; különben `ignored` + log.
3. Claim `payment_provider_event (provider, eventId)`; duplikátum → 200 no-op.
4. Attempt keresése `metadata.invohub_attempt_id` / `client_reference_id`
   alapján, **és** keresztellenőrzés: `attempt.externalId === session.id`,
   `attempt.connectionId` accountja === esemény accountja.
5. Tranzakcióban: számla `FOR UPDATE`, majd **pontos egyezés** vizsgálat:
   - a számla nyitott (`sent | unpaid | overdue | partially_paid`, nem
     sztornózott, nem díjbekérő-konvertált stb. — az
     `isMatchableInvoiceKind` logikát újrahasznosítjuk),
   - `event.currency === invoice.currency` (kisbetű-normalizálva),
   - `event.amount_total` (minor) **=== aktuális hátralék** (minor),
   - az attempt még nem `succeeded`.
   Ha mind igaz → `markInvoicePaidLocked(tx, userId, inv, { paidAmount,
   paidAt: <a fizetés időpontja a szolgáltatótól>, paymentMethod: "card" })`,
   attempt `succeeded`, oldal `paid`, értesítés a kiállítónak.
6. **Bármely eltérés** (összeg, pénznem, nem nyitott számla, második sikeres
   fizetés) → **nem módosítjuk a számlát**; attempt `needs_review` +
   `reviewReason`, oldal `needs_review` (nincs több online fizetés), és
   értesítés: „Online fizetés érkezett, ellenőrizd”. A kiállító a számla
   oldalán kézzel könyveli (részfizetésként / túlfizetésként) vagy a saját
   Stripe Dashboardján visszatérít.
7. Hibánál release + 500 (a szolgáltató újrapróbál), mint a billing webhook.

**Miért nem részfizetés automatikusan?** A CLAUDE.md 2. fázis szabálya
(csak pontos, egyértelmű egyezés auto-confirm) szellemében: a hozzárendelés
itt biztos (metadata), de az **összeg** eltérése mindig emberi döntés.
Tipikus ok: a vevő közben átutalással részben fizetett, és a régi összegű
session-t fejezte be.

**Visszatérítés / chargeback:** `charge.refunded` vagy elvesztett
`charge.dispute.closed` egy már `succeeded` attempten → **nem** fordítjuk
vissza automatikusan a számla fizetett állapotát; értesítés + a számla
oldalán „Fizetés visszavonása” javaslat (a release worktree
`reverseInvoicePaymentLocked`-ját használja, emberi megerősítéssel).

### 7.6 Kapcsolat a banki párosítással (2. fázis)

- A kártyás fizetés a felhasználó bankszámlájára **Stripe-payoutként**
  érkezik: több fizetés összege, díjak levonásával, „STRIPE” közleménnyel.
  Ez sosem egyezik pontosan egy számlával → a párosító `review`-ba teszi
  vagy nem talál jelöltet. **Nem kell** külön szabály a kettős könyvelés
  ellen, mert a gatewayen kifizetett számla már nem nyitott
  (`isOpenInvoice` false), így a payout nem párosítható hozzá.
- Későbbi szelet: a bank review sorban a „Stripe/Revolut payout” típusú
  tételeket felismerjük és „online fizetések kifizetése” címkével
  elrejthetővé tesszük (a payout tételes bontása a Stripe Balance
  Transactions API-ból) — nem PR1.
- **Fordított sorrend:** ha a vevő átutalt (bank import auto-confirm
  fizetettnek jelölte), és utána még kártyával is fizet → 7.5/6. pont:
  `needs_review`, a számla nem változik, a kiállító visszatérít.
- A QR-es átutalás közleménye a **számlaszám**, így a meglévő
  `remittanceContainsInvoiceNumber` alapú auto-confirm működik rá.

### 7.7 Sztornó és helyesbítő hatása

- **Sztornó** (az eredeti `cancelled` lesz): a sztornót kiállító
  tranzakció után az oldal `cancelled`, az összes nyitott attempt
  `expired` (Stripe: `POST /v1/checkout/sessions/:id/expire` a connected
  accounton, best effort; Revolut: order cancel — végpont **UNVERIFIED**).
  Késve beérkező sikeres fizetés → 7.5/6: `needs_review` +
  értesítés („sztornózott számlára érkezett fizetés — térítsd vissza”).
- **Helyesbítő** (a 2026-09-22-i owner-döntés szerint különbözeti sorok):
  az eredeti számla oldalát `closed` (`closedReason: modified`) állapotba
  tesszük, nyitott sessionöket lejáratjuk. A kiállító a számla oldalán
  „Fizetési oldal újranyitása” gombbal új oldalt nyithat, amelynek összege
  **az eredeti + az összes helyesbítő különbözete − eddig fizetett**. Ez az
  összeg-számítás adó/jogi kérdés (melyik dokumentumra „fizet” a vevő) →
  **owner + adó-szakértő sign-off**, addig a helyesbített számlán nincs
  online fizetés.

---

## 8. Biztonság

- **Titkok:** szolgáltatói secret kulcsok AES-256-GCM-mel, külön env
  kulccsal (`PAYMENT_CREDENTIALS_KEY`), rotációs szkripttel; sosem kerülnek
  a kliensre, logba, hibaüzenetbe. Platform-titkok (`STRIPE_SECRET_KEY`,
  `STRIPE_CONNECT_WEBHOOK_SECRET`) csak env-ben, sosem `EXPO_PUBLIC_*`.
  Teszt kizárólag Stripe **sandbox** kulccsal; élő kulcsot agent nem használ,
  nem kér, nem commitol.
- **Tenant-izoláció:** minden szerveroldali szolgáltatói hívás egy
  `connection` sorból indul, amit `userId` + `companyId` alapján töltünk be;
  a Stripe-hívásokban a `Stripe-Account` mindig a kapcsolatból jön, sosem a
  kérésből.
- **SSRF:** kimenő HTTP csak rögzített hostokra (`api.stripe.com`,
  `merchant.revolut.com`, `sandbox-merchant.revolut.com`). Felhasználói URL-t
  (Wise link) **soha nem kér le a szerver**; csak `https://` + host
  allowlist (`wise.com`) validáció, és a fizető oldalon kiírjuk a célhostot.
  Redirect csak allowlistes checkout hostra (open redirect ellen).
- **Webhookok:** raw body aláírás-ellenőrzés, időbélyeg-tolerancia,
  `livemode` és account egyeztetés, idempotencia event id-vel, a payload
  összegét nem hisszük el vakon (Stripe-nál a sessiont/PI-t a connected
  accountról vissza is kérhetjük, mint a billing webhook a subscriptiont).
- **Nyilvános oldal:** 256 bites token, csak hash alapján keresünk
  (időzítéses támadás ellen nincs string-összehasonlítás a tokenen);
  rate limit IP-nként a `GET /api/pay/*`-ra (pl. 60/perc) és szigorúbb a
  `POST …/checkout`-ra (pl. 10/perc/token és 20/perc/IP) — a Stripe is kéri
  a session-létrehozó endpoint védelmét
  (<https://docs.stripe.com/api/checkout/sessions/create>). Az in-memory
  limiter példányonkénti; a checkout attempt sorok száma tokenenként
  órai plafonnal (DB-ben számolva, mint `lib/partners/rate-limit.ts`)
  a valódi korlát. `Referrer-Policy: no-referrer` a `/pay/` oldalon, hogy a
  token ne szivárogjon külső linkekre. Token-rotálás: a kiállító a számla
  oldalán „Új link” gombbal érvénytelenítheti a régit.
- **Account Link URL**-t nem küldünk e-mailben (Stripe kérése).
- **Security review** kötelező a PR1 előtt (`security-reviewer` agent):
  `app/api/pay/*`, `app/api/payments/*`, titkosítás.

---

## 9. Csomagok / entitlement

A `docs/plans/2026-12-05-pricing-and-stripe.md` táblázatában még nincs sor.
Javaslat: **banki átutalás QR** minden csomagban (ingyenes, növeli a
fizetési hajlandóságot); **online kapuk** az Alap csomagtól. Owner-kérdés.
Az entitlement a `lib/billing/entitlements.ts` mintáját követi
(`canUsePaymentGateways(plan)`), és a gate a composer-blokkon + a
connection-létrehozó route-on is fut.

---

## 10. Jog / ÁSZF (ügyvédi ellenőrzés kell)

- **Pénzforgalmi szolgáltatás?** A tervezett modellben az InvoHub **soha nem
  kerül a pénzforgalom útjába**: a Stripe direct charge a felhasználó
  Stripe-fiókján jön létre, a Revolut order a felhasználó merchant fiókján,
  az átutalás a felhasználó bankszámlájára megy. Az InvoHub technikai
  szolgáltatást nyújt (link, oldal, értesítés). Ezért **várhatóan** nem
  minősül pénzforgalmi szolgáltatónak (a PSD2 „technikai szolgáltató”
  kivétele, a magyar Pft. megfelelő pontja) — **UNVERIFIED, jogi
  véleményt kell kérni**, különösen ha application fee-t szedünk (1.5/2–3).
- **ÁSZF kiegészítés:** az InvoHub nem fél a vevő és a kiállító közötti
  fizetésben; a szolgáltatói szerződést (Stripe Connected Account Agreement,
  Revolut, Wise feltételek) a felhasználó maga köti; visszatérítés, vita,
  díjak a felhasználó és a szolgáltató között; az InvoHub nem felel a
  szolgáltató kieséséért; a „fizetve” jelzés tájékoztató jellegű, a
  könyvelés alapja a bankszámla/szolgáltatói kivonat.
- **Adatkezelés:** a fizetési oldal a vevő számlaadatait mutatja tokennel
  védett nyilvános URL-en → az adatkezelési tájékoztatóban (a kiállító
  adatfeldolgozójaként) rögzíteni; a fizető kártyaadatait az InvoHub nem
  látja (Stripe/Revolut hosted page). A token-URL továbbítható — ezt a
  kiállítónak is el kell mondani.
- **Marketing:** a launch gate-ig (sandbox E2E + security review + jogi
  vélemény) a marketing legfeljebb „hamarosan: online fizetés a számláidon”
  szöveget használhat; **nem** állíthatja, hogy „az InvoHub fizetést fogad”.
  A `claims-check` skill fusson a marketing változáson.

---

## 11. Tesztek (TDD, `@/db` mockolva, szolgáltató SDK mockolva)

`lib/`:
- `lib/payments/qr/mnb.test.ts` — 17 mező + 17 LF, `HUF` + egész összeg,
  üres összeg, érvényesség formátum nyári/téli időszámítással, 70/35
  karakteres vágás helyett hiba, 345 bájt plafon UTF-8 ékezetekkel,
  hiányzó BIC → hiba, nem-HUF → hiba.
- `lib/payments/qr/epc.test.ts` — `BCD/002/1/SCT`, BIC üresen, `EUR12.3`
  formátum (záró nullák nélkül? a spec példája `EUR12.3` — ellenőrizni),
  0.01 alatti és 999999999.99 feletti összeg hiba, 140 karakteres közlemény,
  331 bájt plafon, nincs záró elválasztó.
- `lib/payments/iban.test.ts` — HU BBAN → IBAN mod-97, 16/24 jegyű számla.
- `lib/payments/amount.test.ts` — hátralék minor unitban (HUF ×100), 175 Ft
  minimum alatt a kártya rejtve.
- `lib/payments/apply-gateway-payment.test.ts` — pontos egyezés → paid;
  összeg-, pénznem-eltérés, sztornózott, már fizetett, második siker →
  `needs_review` és a számla változatlan; duplikált event → no-op;
  livemode/account eltérés → ignored; release hibánál.
- `lib/payments/stripe/webhook.test.ts` — aláírás hiány/hibás → 400; csak
  `payment_status=paid` számít; async succeeded/failed; expired.
- `lib/payments/revolut/signature.test.ts` (PR2) — több `v1=` érték,
  lejárt időbélyeg, konstans idejű összehasonlítás.
- `lib/payments/page-token.test.ts` — 43 karakter base64url, hash lookup.
- `lib/payments/availability.test.ts` — kapcsolat-alapú elérhetőség
  (aktív kapcsolat + pénznem + entitlement), régi env-alapú logika eltűnik.
- `lib/crypto/secret-box.test.ts` — round-trip, rotáció, rossz kulcs.
- `lib/payments/storno-hook.test.ts` — sztornó → oldal cancelled, sessionök
  expire hívása; helyesbítő → closed.

API (`app/api/**`, route-tesztek mockolt deps-szel):
- `pay/[token]` GET: ismeretlen token 404, paid/cancelled állapotok, nem
  szivárog más számla adata, rate limit 429.
- `pay/[token]/checkout` POST: nem kínált kapcsolat 400, inaktív 409,
  attempt újrahasznosítás, Stripe hívás `stripeAccount`-tal és
  idempotency key-jel, redirect allowlist.
- `payments/connections/stripe`: requireSession, másik user cége 404,
  refresh útvonal új linket ad.

UI / hooks:
- `hooks/usePaymentConnections.test.tsx`, `hooks/usePaymentPage.test.tsx`.
- Settings képernyő render (pending/active/restricted), composer blokk
  (pénznem-szűrés, alapértelmezés).
- `lib/navigation.test.ts` / `lib/settings-navigation.test.ts` új route-ok.
- i18n paritás (`i18n-sync`) a `pay.*` és `settings.payments.*` kulcsokra.
- Playwright (web): sandbox nélküli, mockolt API-val a `/pay/<token>`
  mobil (375) és desktop (1440) nézet.

Manuális QA (owner, sandbox): Stripe sandbox connected account onboarding
→ számla kiállítás → `/pay` → teszt kártya `4242…` → webhook → fizetett;
`4000002500003155` (3DS); dupla fizetés → review. MNB QR beolvasás 3–4
bankappal, EPC QR egy EUR-t kezelő appal.

---

## 12. PR-szeletek

Minden PR külön branch, TDD, `typecheck` + `test:unit` zöld, reviewer
agent után. A **PR1 jog/biztonsági sign-off nélkül nem élesedik**
(launch gate: sandbox E2E, security review, ÁSZF/adatkezelési szöveg).

**PR0 — alap (kicsi, ship-elhető):** `lib/crypto/secret-box.ts` (a NAV
titkosítás általánosítása, a NAV kód változatlan), `lib/payments/qr/mnb.ts`,
`lib/payments/qr/epc.ts`, `lib/payments/iban.ts` + tesztek. Nincs UI, nincs
séma.

**PR1 — Stripe Connect + fizetési oldal + banki QR:**
1. Séma: `payment_gateway_connection`, `invoice_payment_page`,
   `payment_attempt`, `payment_provider_event`, `company.iban/bic/
   bankAccountHolderName`, `company.defaultOfferedPaymentMethods`.
2. `lib/payments` átírása kapcsolat-alapúra (a stubok törlése/átírása, az
   `app/api/payments+api.ts` 501-es útja helyett az új route-ok).
3. Stripe onboarding route-ok + Settings → Fizetési kapuk (Stripe + banki
   adatok).
4. Composer blokk + oldal létrehozás kiállításkor + számla oldalán
   „Fizetési oldal” kártya (link másolás, új link, lezárás).
5. `/pay/<token>` oldal, PDF letöltés, MNB/EPC QR, Stripe Checkout gomb.
6. Stripe Connect webhook + `apply-gateway-payment`.
7. Sztornó/helyesbítő hook.
8. E-mail gomb + PDF QR.
Ha túl nagy: PR1a (1–2, 5 csak QR-rel, 8) és PR1b (Stripe: 3, 4, 6, 7).

**PR2 — Revolut:** kulcs-beillesztés, validálás, webhook regisztráció,
order létrehozás, HMAC webhook. Előtte a Revolut partnercsapattól írásos
válasz: van-e platform-OAuth (ha igen, azt használjuk a kulcs helyett).

**PR3 — Wise:** `wise_link` kapcsolat (URL), `company_bank_account` tábla
több pénznemű számlához (Wise HUF/EUR IBAN), oldalon „Fizetés Wise-zal”
link + QR a Wise IBAN-ra; fizetve-jelzés csak bank importból.

**Később — SimplePay, Barion:** merchant kulcs beillesztés (saját szerződés
kell minden felhasználónak), IPN/callback aláírás; Barion Bridge-et **nem**
használjuk (pénzkezelés lenne).

Gate-elt (CLAUDE.md szerint Ship nem merge-elheti automatikusan): bármely
ÁSZF/adatkezelési szöveg, marketing szöveg, application fee, és a
helyesbítő-összeg szabály → PR humán sign-offra.

---

## 13. Nyitott kérdések az ownernek

1. **Application fee:** nincs (javasolt), vagy %/fix díj? Ha van, ki és
   hogyan számláz róla (adó-szakértő)?
2. **Csomagok:** QR minden csomagban + kapuk az Alap csomagtól — jó így?
3. **Stripe fióktípus:** jó a „full Dashboard, Stripe viseli a veszteséget”
   (régi Standard) modell? (Express-nél mi kezelnénk a vitákat és mi
   viselnénk a negatív egyenleg kockázatát.)
4. **Összeg-eltérés:** jó, hogy minden eltérés review-ba megy (nem
   automatikus részfizetés), ellentétben a bank-importnál elfogadott
   „hiány = részfizetés” szabállyal?
5. **Díjbekérőn** is legyen fizetési oldal? (Akkor a fizetés után a
   díjbekérő→számla konverziót kell felajánlani.)
6. **Helyesbített számla** fizetési összege: eredeti + különbözetek −
   fizetett? (adó-szakértő)
7. **NAV `paymentMethod`:** „átutalás” módú számlát kártyával fizetnek —
   kell-e bármi teendő? (adó-szakértő; feltételezésünk: nem)
8. **PDF QR:** egy QR legyen (fizetési oldal *vagy* átutalási QR), és ha
   mindkettő lehetséges, melyik?
9. **Revolut:** megkeressük-e a Revolut partnercsapatot platform-OAuth
   ügyében PR2 előtt?
10. **Jogi vélemény** (pénzforgalmi szolgáltatás kivétel, ÁSZF,
    adatkezelés): ki és mikor?
11. **Nyilvános link élettartama:** lejárjon-e a fizetési oldal (pl. a
    határidő + 90 nap), vagy amíg a számla nyitott?
12. **Accounts v2 vs v1:** ha a v2 sandboxban még preview, mehetünk v1 +
    controller properties-zel?

---

## Források (elérve: 2026-12-05)

Stripe
- <https://docs.stripe.com/connect/accounts>
- <https://docs.stripe.com/connect/accounts-v2/connected-account-configuration>
- <https://docs.stripe.com/connect/accounts-v2/saas-platform-payments-billing>
- <https://docs.stripe.com/connect/integration-recommendations>
- <https://docs.stripe.com/connect/hosted-onboarding.md?accounts-namespace=v2>
- <https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted>
- <https://docs.stripe.com/connect/webhooks.md?accounts-namespace=v2>
- <https://docs.stripe.com/currencies>
- <https://docs.stripe.com/payments/payment-methods/payment-method-support>
- <https://docs.stripe.com/api/checkout/sessions/create>
- <https://stripe.com/connect/pricing>

Revolut
- <https://developer.revolut.com/docs/api/merchant.yaml>
- <https://developer.revolut.com/docs/guides/merchant/accept-payments/online-payments/hosted-checkout-page/api.md>
- <https://developer.revolut.com/docs/guides/merchant/monitor-and-observe/webhooks/verify-the-payload-signature> (403, kereső-kivonat)
- <https://developer.revolut.com/docs/merchant/create-webhook> (kereső-kivonat)
- <https://developer.revolut.com/docs/guides/accept-payments/get-started/apply-for-a-merchant-account> (kereső-kivonat)
- <https://help.revolut.com/business/help/merchant-accounts/payments/in-which-currencies-can-i-accept-payments/> (kereső-kivonat)
- <https://hookdeck.com/webhooks/platforms/guide-to-revolut-webhooks-features-and-best-practices> (harmadik fél)

Wise
- <https://wise.com/help/articles/4qr3kkvIQlHNiD8BegEB4u/getting-paid-to-your-wise-business-by-payment-link>
- <https://wise.com/help/articles/2ns36RddtM1kAb5vbWxGMx/getting-paid-to-your-wise-business-by-card-apple-pay-or-google-pay> (kereső-kivonat)
- <https://docs.wise.com/llms.txt>
- <https://docs.wise.com/guides/product/accounts/mca-webhooks.md>
- <https://docs.wise.com/guides/developer/auth-and-security/personal-api-token.md>

QR / bank
- <https://www.mnb.hu/letoltes/qr-kod-utmutato-20190712-en.pdf> (nem válaszolt)
- <https://www.mnb.hu/en/payments/instantpayments/guidelines> (nem válaszolt)
- <https://github.com/hubipe/QrPaymentHU> (MIT, `src/QrPayment.php`)
- <https://hvg.hu/gazdasag/20240902_qvik-MNB-fizetes-azonnali-atulalas-vasarlap-keszpenzmentes-ebx>
- EPC069-12 v3.0 (fenti europeanpaymentscouncil.eu PDF)

SimplePay / Barion
- <https://www.otpbank.hu/portal/hu/Kartyaelfogadas/Simplepay>
- <https://mkvk.hu/hu/letolthetoanyagok/kedvezmenyek/simplepay_online_tajekoztato_2026>
- <https://www.barion.com/en/business/barion-bridge>
- <https://barion.com/de/prices-and-conditions>
- <https://docs.barion.com/Marketplace> (403, kereső-kivonat)
