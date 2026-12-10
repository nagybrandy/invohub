# InvoHub External API

Integrációs dokumentáció külső alkalmazásoknak (ERP, script, webhook, stb.).

> A publikus, kétnyelvű változat az alkalmazásban a `/developers` oldalon érhető el
> (forrása `lib/developers/api-reference.ts`; a `lib/developers/api-reference.test.ts`
> ellenőrzi, hogy pontosan az `app/api/v1/**` végpontjait tartalmazza). Ha ez a fájl és a
> kód eltér, a kód az irányadó — ezt a fájlt a végpontok változásakor frissíteni kell.

**Verzió:** v1
**Auth:** API kulcs (public + secret)
**Formátum:** JSON (`Content-Type: application/json`)

---

## 1. Alap URL

| Környezet | Base URL |
|-----------|----------|
| Production | `https://www.invohub.hu` (lásd `docs/domain-architecture.md`) |
| Local dev | `http://localhost:8081` |

Minden végpont: `{BASE_URL}/api/v1/...`

---

## 2. Hitelesítés

### API kulcs létrehozása

1. Jelentkezz be az InvoHub-ba.
2. **Beállítások → API kulcsok** menüpont.
3. Adj nevet az integrációnak, majd **Új kulcspár generálása**.
4. Mentsd el a **secret key**-t — csak egyszer jelenik meg.

A kulcs a bejelentkezett felhasználó számláihoz kötődik (cégprofil, e-mail beállítások, NAV adatok). **Minden végpont csak a kulcshoz tartozó user adatait éri el** — egy másik user rekordjára mutató id mindig `404`-et ad (nincs létezés-leak). A Beállítások → API kulcsok oldalon létrehozott kulcs teljes hozzáférésű; az alkalmazás integrációkhoz korlátozott hatókörű kulcsot is kiállíthat, ami a hatókörén kívüli végpontra `403` + `code: "insufficientScope"` választ kap.

### Kérés fejlécek

**1. Bearer token (ajánlott)**

```http
Authorization: Bearer ih_pk_<public>:ih_sk_<secret>
Content-Type: application/json
```

**2. Egyedi fejlécek**

```http
X-InvoHub-Public-Key: ih_pk_...
X-InvoHub-Secret-Key: ih_sk_...
Content-Type: application/json
```

### Hibaformátum

Minden v1 hibaválasz ugyanazt az alakot követi:

```json
{ "error": "Emberi olvasható üzenet.", "code": "someErrorCode" }
```

A `code` mező nem mindig van jelen (pl. egy egyszerű 404-nél elég az `error`), de amikor egy hiba programozottan kezelendő (pl. „ez a számla nem draft”), mindig kap egy stabil `code` értéket — lásd az egyes végpontoknál.

| HTTP | Jelentés |
|------|----------|
| `400` | Validációs hiba / hibás JSON body |
| `401` | Hiányzó, érvénytelen vagy visszavont/letiltott kulcs (a törzsben nincs `code`; a `403` csak korlátozott hatókörű kulcsnál fordul elő: `insufficientScope`) |
| `404` | Erőforrás nem található (ide tartozik: másik user rekordja) |
| `409` | Állapotütközés (pl. nem-draft számla módosítása/törlése, dupla konverzió, még futó Idempotency-Key kérés) |
| `422` | Érthető, de nem teljesíthető kérés (pl. hiányzó vevő cím vagy hiányos cégprofil véglegesítéskor, újrahasznált Idempotency-Key) |
| `429` | Rate limit túllépve |
| `500` / `502` | Szerver / NAV hiba |

---

## 3. Rate limit

Kulcsonként **120 kérés / perc** (fix ablak). A számláló a szerverpéldányonként, memóriában él (nincs közös tároló), ezért ez egy védelmi korlát, nem pontos globális kvóta. A limit túllépésekor:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 37
```

```json
{ "error": "Rate limit exceeded. Try again later.", "code": "rateLimited" }
```

---

## 4. Idempotency-Key

Az állapot-létrehozó POST végpontokon (**számla létrehozás, véglegesítés, sztornó, helyesbítés, díjbekérő konvertálás, e-mail küldés**) opcionálisan megadható az `Idempotency-Key` fejléc:

```http
Idempotency-Key: <egyedi string, pl. UUID>
```

Szabályok:

- **Ugyanaz a kulcs + ugyanaz a végpont + ugyanaz a request body**, ugyanattól a felhasználótól, **24 órán belül** → a **korábbi válasz visszajátszása** (nem történik második számla/szám-kiosztás/e-mail/NAV hívás).
- A kulcs a **végponthoz is kötve van** (HTTP metódus + útvonal, pl. `/api/v1/invoices/<id>/finalize`): ugyanaz a kulcs egy másik végponton vagy másik számlán → `422`, soha nem egy másik kérés válasza.
- **Ugyanaz a kulcs, más request body** → `422` és `code: "idempotencyKeyConflict"`.
- **Egyidejű kérések**: ha az első, ugyanazzal a kulccsal küldött kérés még fut (pl. timeout utáni azonnali retry), a második `409` választ kap `code: "idempotencyKeyInProgress"` kóddal és `Retry-After: 1` fejléccel — a művelet csak egyszer fut le. Várj, majd küldd újra ugyanazt a kérést: a befejezett első válasz visszajátszódik.
- **Szerverhiba (5xx) vagy megszakadt feldolgozás esetén a kulcs nem tárolódik** — ugyanazzal a kulccsal biztonságosan újrapróbálható.
- A kulcs legfeljebb 255 karakter lehet (hosszabb → `400`, `code: "idempotencyKeyTooLong"`).
- 24 óra után a kulcs lejár, újrafelhasználható.
- A kulcs a **felhasználóhoz** van kötve — más felhasználó ugyanazt a kulcsot szabadon újra felhasználhatja.
- Ha nincs `Idempotency-Key` fejléc, a kérés mindig ténylegesen lefut (nincs védelem duplikált POST-ok ellen).

Ajánlott: mindig generálj egy stabil kulcsot (pl. a saját rendszered tranzakció-azonosítójából) minden retry-képes híváshoz.

---

## 5. Számla végpontok

### 5.1 Lista

`GET /api/v1/invoices`

Query paraméterek (ugyanaz a szűrés, mint a belső listánál):

| Paraméter | Leírás |
|-----------|--------|
| `status` | `draft`, `proforma`, `sent`, `paid`, `partially_paid`, `unpaid`, `overdue`, `cancelled` |
| `search` | Ügyfélnév / számlaszám / adószám részlet |
| `needsExchangeRate` | `1` vagy `true`: csak a használható árfolyam nélküli, kiállított, nem HUF-os számlák |
| `limit` | Oldalméret (default 30, max 100) |
| `offset` | Lapozás |

```bash
curl "https://www.invohub.hu/api/v1/invoices?status=sent&limit=10" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET"
```

Válasz (`200`):

```json
{
  "invoices": [ { "...": "..." } ],
  "total": 42,
  "limit": 10,
  "offset": 0
}
```

### 5.2 Számla létrehozása

`POST /api/v1/invoices`

Draft vagy azonnal véglegesített számlát hoz létre. Alapértelmezetten **nem küld e-mailt** (`sendEmail: false`) — egy `status` nélküli (vagy `status: "draft"`) hívás tehát valódi, még számozatlan draftot hoz létre, amit a `POST .../finalize` és a `POST .../send` végpontokkal lehet tovább vinni.

> ⚠️ **`sendEmail: true`:** ha explicit kéred az e-mailt, és a számla még draft, a rendszer a küldés előtt **véglegesíti** (számot oszt ki, `status` → `sent`) — lásd `lib/invoices/send-invoice-email.ts`. A véglegesítés kapui (vevő cím → `buyerAddressMissing`, hiányos cégprofil → `companyProfileIncomplete`, hiányzó címzett) ilyenkor is érvényesek; ha bármelyik elbukik, a számla draft marad és nem kap számot. *(Változás 2026-09-22: korábban a `sendEmail` alapértéke `true` volt.)*

#### Request body

| Mező | Típus | Kötelező | Leírás |
|------|-------|----------|--------|
| `clientName` | string | igen | Ügyfél neve |
| `lineItems` | array | igen | Legalább 1 tétel |
| `lineItems[].description` | string | igen | Tétel leírás |
| `lineItems[].quantity` | number | igen | Mennyiség |
| `lineItems[].unitPrice` | number | igen | Egységár |
| `lineItems[].vatRate` | `0 \| 5 \| 18 \| 27` | nem | ÁFA % (default: `27`) |
| `lineItems[].vatCategory` | string | nem | `normal`, `AAM`, `TAM`, `KBAET`, `KBAUK`, `FAD`, `EUFAD37`, `ATK` (a régi `AHK` már nem érvényes NAV-kód, beküldése elutasításra kerül); ha kihagyod: `AAM` alanyi adómentes cégprofilnál, különben `normal`. Nem `normal` kategóriánál a `vatRate` 0 lesz |
| `lineItems[].vatExemptionReason` | string | nem | Mentesség/fordított adózás indoklása (opcionális szöveg) |
| `lineItems[].unit` | string | nem | Mértékegység (pl. `db`, `óra`, `nap`) — a PDF/HTML a mennyiség mellett jeleníti meg |
| `invoiceNumber` | string | nem | Egyedi szám; ha nincs, auto-generált véglegesítéskor |
| `documentType` | string | nem | `invoice`, `proforma`, `advance` (default: `invoice`). A kód a `storno` és `modify` értéket is elfogadja, de ilyen bizonylatot a `storno` / `modify` végpontokkal kell indítani |
| `clientTaxNumber` | string | nem | Ügyfél adószáma |
| `clientZipCode` | string | csak véglegesítéskor | Vevő irányítószáma — a számla saját SNAPSHOTja (lásd lent) |
| `clientCity` | string | csak véglegesítéskor | Vevő települése — snapshot |
| `clientAddress` | string | csak véglegesítéskor | Vevő utca/házszáma — snapshot |
| `clientCountry` | string | nem | Vevő országa (opcionális; belföldi vevőnél kihagyható) |
| `clientEuVatNumber` | string | nem | Vevő közösségi adószáma (fordított adózáshoz) |
| `issueDate` | string | nem | `YYYY-MM-DD` (default: ma) |
| `fulfillmentDate` | string | nem | Teljesítés dátuma, `YYYY-MM-DD` — a PDF-en és a NAV XML-ben is ez szerepel; az automatikus MNB árfolyam is erre a napra kerül lekérésre (Áfa tv. 80. §) |
| `dueDate` | string | nem | `YYYY-MM-DD` (default: issueDate) |
| `status` | string | nem | `draft`, `proforma`, `sent`, `paid`, `unpaid`, `overdue`, `cancelled` (default: `draft`) |
| `currency` | string | nem | Hárombetűs ISO pénznemkód (pl. `HUF`, `EUR`, `USD`); default: `HUF`, külföldi cégprofilnál `EUR` |
| `exchangeRate` | number | nem | Manuális HUF árfolyam nem-HUF pénznemhez. Ha kihagyod, a rendszer automatikusan lekéri a teljesítés napjára (`fulfillmentDate`, ennek hiányában az `issueDate`-re — Áfa tv. 80. §) vagy az azt megelőző legutóbbi MNB-publikált napra érvényes hivatalos MNB árfolyamot — lásd 7.1. szakasz — és ha ez sikeres, azzal menti a számlát; ha az MNB nem elérhető, a számla árfolyam nélkül marad (utólag pótolható a szerkesztő felületen). |
| `paymentMethod` | string | nem | `transfer`, `cash`, `card`, `other` |
| `notes` | string | nem | Megjegyzés a számlán |
| `sendEmail` | boolean | nem | E-mail küldés (default: `false`); `true` egy draftot a küldés előtt véglegesít — lásd a fenti megjegyzést |
| `emailTo` | string \| string[] | nem | Címzett(ek) felülírása |
| `emailCc` | string \| string[] | nem | Másolat (Cc) címzettek |
| `submitToNav` | boolean | nem | NAV beküldés kérése akkor is, ha az automatikus (véglegesítéskori) beküldés nem futott (default: `false`) |

> ⚠️ **Vevő cím — Áfa tv. 169. § e):** a `clientZipCode`/`clientCity`/`clientAddress` mezők a számlán szereplő **snapshot** címet adják meg (a kiállítás pillanatában, függetlenül attól, hogy az ügyfél később elköltözik-e) — nem az `/api/v1/clients` végponton tárolt ügyfél aktuális címét. Draft (`status: "draft"` vagy nincs `status`) létrehozásakor a cím hiányozhat; amint a `status` bármi más lesz (vagy a `POST .../finalize` fut le), a vevő neve **és** teljes címe (mind a három mező) kötelező — hiányában a válasz `422` + `code: "buyerAddressMissing"`. Díjbekérő (`documentType: "proforma"`) esetén ez soha nem kötelező — a díjbekérő nem adóügyi bizonylat.

#### Példa — cURL (draft létrehozása, e-mail nélkül — ez az alapértelmezés, a `sendEmail: false` csak az egyértelműség kedvéért szerepel)

```bash
curl -X POST "https://www.invohub.hu/api/v1/invoices" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 6e6e6f76-invoice-2026-001" \
  -d '{
    "clientName": "Acme Kft.",
    "clientTaxNumber": "12345678-1-23",
    "lineItems": [
      { "description": "Consulting — June 2026", "quantity": 10, "unitPrice": 120, "vatRate": 27 }
    ],
    "sendEmail": false
  }'
```

#### Sikeres válasz (`201`)

```json
{
  "invoice": {
    "id": "EXAMPLE_INVOICE_ID",
    "invoiceNumber": "",
    "status": "draft",
    "clientName": "Acme Kft.",
    "...": "..."
  },
  "navSubmission": null,
  "nav": null,
  "email": { "sent": false, "skipped": true }
}
```

Hibák: `400` — validációs hiba vagy hibás JSON (az `error` megnevezi a mezőt, nincs `code`); `422` + `buyerAddressMissing` / `companyProfileIncomplete` (utóbbinál a `missingFields` tömb).

### 5.3 Számla lekérdezése

`GET /api/v1/invoices/{id}`

```bash
curl "https://www.invohub.hu/api/v1/invoices/EXAMPLE_INVOICE_ID" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET"
```

Válasz (`200`): `{ "invoice": { "...": "..." } }`

### 5.4 Draft frissítése

`PATCH /api/v1/invoices/{id}`

**Csak draft állapotú** számla módosítható — a request body ugyanazokkal a szabályokkal validált, mint a létrehozásnál (5.2), beleértve a hiányos vevő cím `422` + `code: "buyerAddressMissing"` válaszát is, ha a `status` mező itt már nem `"draft"`. A teljes törzset várja (`clientName` és `lineItems` kötelező), a `fulfillmentDate`, `emailTo`, `emailCc`, `sendEmail` mezőket nem módosítja. Validációs hiba: `400` + `code: "validationError"`. Ha a `status` már nem `draft`, a PATCH véglegesíti a számlát, és a `200` válasz `{ "invoice": {...}, "nav": ... }` alakú. Egy már véglegesített (nem-draft) számla módosítása `409`-et ad:

```json
{ "error": "Only a draft invoice can be updated.", "code": "notDraft" }
```

```bash
curl -X PATCH "https://www.invohub.hu/api/v1/invoices/EXAMPLE_INVOICE_ID" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "clientName": "Acme Kft.",
    "lineItems": [{ "description": "Consulting", "quantity": 12, "unitPrice": 120 }]
  }'
```

### 5.5 Draft törlése

`DELETE /api/v1/invoices/{id}`

**Csak draft állapotú** számla törölhető — a folytonos számozás miatt egy véglegesített bizonylat **soha nem törölhető** (helyette: sztornó, 5.7). Nem-draft számla törlési kísérlete `409`-et ad ugyanazzal a `notDraft` kóddal, mint a PATCH-nél. Sikeres törlés: `204 No Content`.

### 5.6 Véglegesítés

`POST /api/v1/invoices/{id}/finalize`

Draftból véglegesített bizonylatot csinál — **pontosan ugyanazon a kódúton oszt ki számot**, mint az alkalmazás UI-ja (`lib/invoices/service.ts` `upsertInvoice`/`assignInvoiceNumberIfNeeded`, a composer „Véglegesítés” gombjával megegyező logika): egy díjbekérő (`documentType: "proforma"`) `status: "proforma"` lesz, minden más `status: "unpaid"`. **Nem küld e-mailt** — ehhez lásd 5.11.

Nem-draft számlán `409` + `code: "notDraft"`. Hiányos vevő cím esetén (Áfa tv. 169. § e) — lásd az 5.2 figyelmeztetést) `422` + `code: "buyerAddressMissing"`, szám kiosztása nélkül.

```bash
curl -X POST "https://www.invohub.hu/api/v1/invoices/EXAMPLE_INVOICE_ID/finalize" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET" \
  -H "Idempotency-Key: 6e6e6f76-invoice-2026-001-finalize"
```

Válasz (`200`): `{ "invoice": { "invoiceNumber": "INV-2026-00007", "status": "unpaid", "...": "..." }, "nav": null }` — a `nav` a NAV-beküldés eredménye (`{ outcome, submission }`), ha a NAV be van állítva, különben `null`. Hiányos cégprofil: `422` + `companyProfileIncomplete`.

### 5.7 Sztornó

`POST /api/v1/invoices/{id}/storno`

Sztornó (törlő) bizonylatot hoz létre, és az eredetit `cancelled` állapotba állítja. Ez a **javítás/korrekció útja** egy már véglegesített, hibás számlára — soha nem törölhető helyette (5.5). Díjbekérőre `400` + `code: "proformaNotStornoable"`; már sztornózott bizonylatra `400` (`code` nélkül). Sikeres válasz: `201` `{ "invoice": {...}, "nav": ... }` — a sztornó már végleges, ezért véglegesítéskor a NAV felé is jelentésre kerül, ha a NAV be van állítva.

### 5.8 Helyesbítés

`POST /api/v1/invoices/{id}/modify`

Helyesbítő (korrekciós) draftot indít. A NAV a helyesbítő tételeit **különbözetként** kezeli, ezért a draft nulla különbözettel indul: az eredeti számla minden tételéhez két sor kerül bele, sorrendben
(a) egy **ellentételező sor** (azonos megnevezés, egység, egységár, ÁFA — negatív mennyiséggel), és
(b) az eredeti tétel **szerkeszthető másolata**.
A draft végösszege így 0; a másolatokat kell a helyes értékekre átírni (a változatlan párokat törölni lehet), és ami marad, az pontosan a különbözet. Ezt a draftot a `PATCH`/`finalize` végpontokkal lehet tovább szerkeszteni és véglegesíteni; a NAV-nak minden sor `lineOperation: CREATE`-ként, folytatólagos `lineNumberReference`-szel megy. Díjbekérőre `400` + `code: "proformaNotStornoable"`. Sikeres válasz: `201` `{ "invoice": {...} }`.

### 5.9 Díjbekérő → számla konverzió

`POST /api/v1/invoices/{id}/convert`

„Számla készítése ebből” — egy díjbekérőt (proforma) draft számlává alakít (`201`, `{ "invoice": {...} }`). Nem-proforma vagy sztornózott proforma esetén `400` (`code: "notProforma"` / `code: "cancelled"`). **Ugyanaz a díjbekérő csak egyszer konvertálható**, amíg a konverzió él (nem sztornózott) — egy második konverziós kísérlet `409`-et ad, és visszaadja a már létező számlát:

```json
{ "error": "This proforma was already converted.", "code": "alreadyConverted", "invoice": { "...": "..." } }
```

### 5.10 PDF

`GET /api/v1/invoices/{id}/pdf`

`Content-Type: application/pdf` — ugyanaz a generátor, mint a belső alkalmazásban (Beállítások → PDF megjelenés testreszabással).

```bash
curl "https://www.invohub.hu/api/v1/invoices/EXAMPLE_INVOICE_ID/pdf" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET" \
  -o invoice.pdf
```

### 5.11 E-mail küldés

`POST /api/v1/invoices/{id}/send`

Számla e-mail küldése PDF csatolmánnyal, `to`/`cc` felülírással (és opcionális `templateType`, default `invoice_notification`); a törzs elhagyható. Ha a számla még draft, ez a hívás is véglegesíti (ugyanaz a szabály, mint az 5.2 figyelmeztetésben).

```json
{ "to": "billing@acme.hu", "cc": ["ceo@acme.hu"] }
```

Válasz (`200`): `{ "invoice": { "...": "..." }, "to": [...], "cc": [...], "pdfAttached": true }` (nincs `ok` mező). Hibák a `code` szerint: `404 invoiceNotFound`, `422 noRecipient` / `buyerAddressMissing` / `companyProfileIncomplete`, `409 invoiceFinalized`, `502 emailSendFailed`, `500 pdfFailed` / `templateNotFound`.

### 5.12 Fizetettnek jelölés

`POST /api/v1/invoices/{id}/mark-paid`

```json
{ "paymentMethod": "transfer", "paidAmount": 50000, "paidAt": "2026-07-10T12:00:00.000Z" }
```

`paymentMethod`, `paidAmount`, `paidAt` mind opcionális — `paidAmount` hiányában a teljes fennmaradó összeg kerül rögzítésre. Ismételt hívás **hozzáadja** a befizetést a korábbihoz (részteljesítés) — ezért ez a végpont **nem** Idempotency-Key védett, a szándékos ismétlés a funkció része.

### 5.13 NAV beküldés státusz

`GET /api/v1/invoices/{id}/nav`

Az adott számlához tartozó összes NAV beküldés (legutóbbi elöl):

```json
{ "submissions": [ { "id": "sub-1", "status": "done", "transactionId": "TX-123", "...": "..." } ] }
```

### 5.14 NAV beküldés (meglévő számla)

`POST /api/v1/invoices/{id}/nav`

Kimenő számla továbbítása a NAV felé. Előfeltétel: NAV technikai user + jelszó a cégprofilban (teszt vagy demo mód — production NAV hitelesítő adat ebben a repóban soha nincs).

Válasz (`200`): `{ "invoice": { "...": "..." }, "navSubmission": { "submissionId": "...", "status": "sent", "mode": "demo", "transactionId": "TX-123", "errorMessage": null } }`

Idempotens: ha a számlának már van folyamatban lévő vagy `done` beküldése, azt adja vissza (`"alreadySubmitted": true`), nem küldi be újra. A NAV-környezet a fiók NAV-beállítását követi (demó vagy teszt mód), a kérésben nem választható. Hibakódok: `409 draftNotSubmittable` (piszkozat), `422 proformaNotSubmittable` (díjbekérő — nem számla), `409 missingExchangeRate`, `502 navSubmitFailed` (a hiba rögzítve, újrapróbálható), egyéb váratlan hiba `500` (`code` nélkül).

**Automatikus beküldés:** minden számla jellegű bizonylat (számla, előleg, sztornó, helyesbítő — díjbekérő nem) véglegesítéskor automatikusan beküldésre kerül, ha a NAV be van állítva (demó mód, vagy teszt mód saját/közös teszt fiókkal). A `finalize`, `storno`, `PATCH` és create válaszokban a `nav` mező mutatja az eredményt. `"submitToNav": true` a create body-ban akkor is kér egy (idempotens) beküldést, ha az automatikus nem futott.

---

## 6. Ügyfél (client) végpontok

| Végpont | Leírás |
|---------|--------|
| `GET /api/v1/clients` | Ügyfelek listája |
| `POST /api/v1/clients` | Új ügyfél (`name` kötelező) |
| `GET /api/v1/clients/{id}` | Egy ügyfél |
| `PATCH /api/v1/clients/{id}` | Ügyfél frissítése |
| `DELETE /api/v1/clients/{id}` | Ügyfél törlése (`204`) |

Mezők: `name` (kötelező), `email`, `taxNumber`, `euVatNumber`, `address`, `city`, `zipCode`, `country`, `partyType` (`company` | `private_person`). A PATCH ugyanezeket fogadja, mind opcionálisan. Válasz: `{ "client": {...} }` (lista: `{ "clients": [...] }`); létrehozás `201`.

```json
{ "name": "Acme Kft.", "taxNumber": "12345678-1-23", "email": "billing@acme.hu" }
```

## 7. Termék (product) végpontok

| Végpont | Leírás |
|---------|--------|
| `GET /api/v1/products` | Termékek/szolgáltatások listája |
| `POST /api/v1/products` | Új termék (`name` kötelező) |
| `GET /api/v1/products/{id}` | Egy termék |
| `PATCH /api/v1/products/{id}` | Termék frissítése |
| `DELETE /api/v1/products/{id}` | Termék törlése (`204`) |

Mezők: `name` (kötelező), `unitPrice`, `vatRate`, `currency`, `unit`, `description`. A PATCH ugyanezeket fogadja, mind opcionálisan. Válasz: `{ "product": {...} }` (lista: `{ "products": [...] }`); létrehozás `201`.

```json
{ "name": "Tanácsadás (óra)", "unitPrice": 15000, "vatRate": 27, "currency": "HUF", "unit": "óra" }
```

---

## 7.1 Árfolyam (MNB) végpont

`GET /api/v1/exchange-rates?currency=EUR&date=2026-09-22`

A hivatalos MNB (Magyar Nemzeti Bank) HUF árfolyamot adja vissza — ugyanaz a
forrás és cache, amit a számla létrehozás/véglegesítés automatikusan használ,
amikor a body nem tartalmaz `exchangeRate`-et (lásd 5.2. szakasz). Elsősorban
akkor hasznos, ha előre meg akarod jeleníteni az árfolyamot a saját UI-odban,
mielőtt beküldenéd a számlát.

**Szabály:** a visszaadott árfolyam a megadott dátumon vagy az azt megelőző
legutóbbi MNB-publikált napon érvényes hivatalos árfolyam — az MNB
hétvégén/ünnepnapon nem publikál, ezért a válasz `rateDate` mezője eltérhet a
kért `date`-től. A `date` paraméterhez az Áfa tv. 80. § szerint a számla
teljesítés dátumát érdemes megadni, ha az ismert, egyébként a kiállítás
dátumát.

| Paraméter | Kötelező | Leírás |
|-----------|----------|--------|
| `currency` | igen | ISO 4217 kód, pl. `EUR` (a `HUF` nem érvényes — arra mindig 1 az árfolyam) |
| `date` | igen | `YYYY-MM-DD` |

```bash
curl "https://www.invohub.hu/api/v1/exchange-rates?currency=EUR&date=2026-09-22" \
  -H "Authorization: Bearer ih_pk_YOUR_PUBLIC:ih_sk_YOUR_SECRET"
```

Sikeres válasz (`200`):

```json
{ "currency": "EUR", "rate": 397.5, "rateDate": "2026-09-22", "source": "MNB" }
```

Hibák: `400` — hiányzó/érvénytelen `currency` vagy `date`, illetve `HUF`; `404` — az MNB-nek nincs adata a kért pénznemhez/dátumhoz a lekérdezési
ablakban; `502` — az MNB szolgáltatása nem volt elérhető.

---

## 8. Teljes integrációs flow — díjbekérő nélkül

```mermaid
sequenceDiagram
  participant App as Külső app
  participant API as InvoHub API

  App->>API: POST /api/v1/clients (ügyfél létrehozása)
  App->>API: POST /api/v1/invoices (alapból draft, e-mail nélkül)
  App->>API: POST /api/v1/invoices/{id}/finalize (szám kiosztása)
  App->>API: GET /api/v1/invoices/{id}/pdf
  App->>API: POST /api/v1/invoices/{id}/send (e-mail)
  App->>API: POST /api/v1/invoices/{id}/mark-paid (fizetés rögzítése)
  opt hibás számla utólag
    App->>API: POST /api/v1/invoices/{id}/storno (javítás)
  end
```

1. **Ügyfél létrehozása** (opcionális, ha még nincs): `POST /api/v1/clients`.
2. **Draft számla létrehozása**: `POST /api/v1/invoices` — alapértelmezetten (`sendEmail` nélkül) nem véglegesül és nem megy ki e-mail.
3. **Véglegesítés**: `POST /api/v1/invoices/{id}/finalize` — ekkortól van végleges `invoiceNumber`.
4. **PDF letöltés/megtekintés** (opcionális): `GET /api/v1/invoices/{id}/pdf`.
5. **Küldés e-mailben**: `POST /api/v1/invoices/{id}/send`.
6. **Fizetés rögzítése**: `POST /api/v1/invoices/{id}/mark-paid`, amint megérkezik az összeg.
7. **Javítás, ha szükséges**: a véglegesített számla soha nem szerkeszthető/törölhető közvetlenül — `POST /api/v1/invoices/{id}/storno` érvényteleníti, utána egy új draft/számla készül helyette (esetleg `modify` a helyesbítő draft-hoz).

Minden retry-képes lépésnél (2, 3, 6, 7) érdemes `Idempotency-Key`-t küldeni (lásd 4. szakasz), hogy egy hálózati timeout miatti retry ne dupláz­za a számot/e-mailt/fizetést.

---

## 9. Biztonság

- A **secret key** titkos — ne commitold, ne logold, ne küldd query stringben.
- Csak **HTTPS** production környezetben.
- Kulcs kompromittálás esetén: Beállítások → API kulcsok → **Visszavonás**, majd új kulcs.
- Minden végpont a kulcshoz tartozó userre szűr — másik user rekordja mindig `404`.

---

## 10. OpenAPI / további végpontok

A fenti a teljes **v1 külső API** — számla teljes életciklus (létrehozás → véglegesítés → PDF → küldés → fizetés/sztornó), ügyfelek és termékek. A belső (session cookie-s) API-k — pl. `/api/invoices`, `/api/clients` — **nem** részei a külső integrációnak, azok csak a webalkalmazás saját UI-ját szolgálják ki.

Kérdés / hiba: hello@codence.hu
