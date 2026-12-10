# Banki integráció: mi kell hozzá, és megoldható-e? (2026-12-04)

Tulajdonosi kérés (2026-12-04): nézzük meg, mi kell a banki integrációhoz, és megoldható-e.
A 2. fázis korai indítását a tulajdonos 2026-12-03-án jóváhagyta.

**Rövid válasz:** igen, megoldható, három lépcsőben.

1. **Kivonatfájl-import (CSV és camt.053).** Nem kell hozzá engedély, szerződés vagy pénz, azonnal építhető.
2. **Élő bankkapcsolat egy engedéllyel rendelkező open banking szolgáltatón keresztül.** Ilyen szolgáltató például a Salt Edge vagy az Enable Banking. Ez is megoldható, de előbb a tulajdonosnak szolgáltatót kell választania és szerződnie, és ügyvédnek meg kell néznie az adatkezelést.
3. **Saját MNB-engedély (számlainformációs szolgáltató, AISP).** Csak akkor éri meg, ha az InvoHub nagy lesz. Ma nem javasolt.

A versenytársak is így oldották meg:
- a **Billingo** 2020 óta a Salt Edge-en keresztül kapcsolódik a bankokhoz;
- a **Számlázz.hu** saját MNB AISP-engedéllyel működik (Autokassza).

Mindkét út járható.

---

## 1. Ami már megvan

- `lib/bank-matching/`: tiszta párosító logika, tesztekkel.
  - Összeg, közlemény, számlaszám, név és dátum alapján pontoz.
  - Csak a pontos, egyértelmű egyezés véglegesíthető automatikusan. Minden más az ellenőrzési sorba (`reviewQueue`) kerül.
- Hiányzik:
  - a kivonat beolvasása;
  - a tárolás;
  - az ellenőrzési sor felülete;
  - a „fizetett” jelölés bekötése (`markInvoicePaid` már létezik).

## 2. Első lépcső: kivonatfájl-import (azonnal építhető)

**Mi kell hozzá:** semmi külső. A felhasználó letölti a kivonatot a netbankból, és feltölti.

- **Formátumok, ebben a sorrendben:**
  1. **camt.053** (ISO 20022 XML): szabványos, a legtöbb magyar vállalati netbank exportálja.
  2. **Bankonkénti CSV** a legnagyobb bankokhoz: OTP, K&H, MBH, Erste, Raiffeisen, UniCredit, CIB, valamint Revolut és Wise. A CSV-k oszlopai bankonként eltérnek, ezért bankonként egy kis leképezés kell, mintafájlokkal tesztelve.
  3. MT940, ha a felhasználók kérik.
- **Duplikáció:** a tranzakció egyedi kulcsa a bank saját azonosítója, ha van. Ha nincs, egy hash a dátumból, összegből, devizából, ellenoldali számlából és közleményből. Ugyanazt a kivonatot kétszer feltöltve sem lesz dupla tétel.
- **Párosítás:**
  - A meglévő `lib/bank-matching` pontozása fut le.
  - Automatikusan csak az egyértelmű egyezés lesz „fizetett”: pontos összeg és deviza, a számla sorszáma a közleményben, és csak egy nyitott számla illik rá.
  - Minden más az ellenőrzési sorba kerül, egy kattintásos „Ez az” / „Nem ez” döntéssel.
  - Részfizetés és túlfizetés soha nem automatikus.
- **Felület (Dóri mintája szerint):**
  - Számlák → „Banki kivonat” oldal: feltöltés, a beolvasott tételek listája, „Párosításra vár (N)”.
  - A Főoldal „Következő lépések” blokkjában egy kártya: „N befizetés vár párosításra”.
- **Adatbázis (csak hozzáadó módosítás):** `bank_statement_import`, `bank_transaction`, `bank_match`. A `bank_match` mező tartalmazza a döntést, a döntő felhasználót és az időpontot.
- **Kockázat:** alacsony. Banki jelszó vagy hozzáférés nem kerül hozzánk, csak a feltöltött fájl.

## 3. Második lépcső: élő bankkapcsolat szolgáltatón keresztül

**Hogyan működik:**
1. A felhasználó az InvoHubban kiválasztja a bankját.
2. Átirányítjuk a bank saját felületére, ahol erős ügyfél-hitelesítéssel (SCA) jóváhagyja a hozzáférést. A magyar bankoknál ez jellemzően átirányításos, és sokszor a mobilappban kell jóváhagyni.
3. A hozzájárulás korlátozott ideig érvényes, utána meg kell újítani.
4. A szolgáltató API-ján naponta lehúzzuk az új tranzakciókat.
5. Ugyanaz a párosító és ellenőrzési sor fut, mint a fájlimportnál.

**Lehetséges szolgáltatók (2026-12-04-i nyilvános adatok, ellenőrizendők):**

| Szolgáltató | Magyar bankok | Árazás | Megjegyzés |
|---|---|---|---|
| **Salt Edge** | Erste és MBH bankcsoport a lefedettségi listán | ajánlat alapján | A Billingo 2020 óta ezt használja. |
| **Enable Banking** | OTP és K&H kiemelve | mennyiségalapú, ajánlat alapján | Mock és éles környezet szerződés előtt is kipróbálható, de nyilvános használathoz szerződés kell. A felületen meg kell jeleníteni a qvik logót. |
| **GoCardless Bank Account Data** | ellenőrizendő | ingyenes csomag havi 50 kapcsolattal, utána havidíj és kapcsolatonkénti díj | A Mollie felvásárlása 2026 közepére várható, a hosszú távú elérhetőség ellenőrizendő. |
| Tink, Yapily, TrueLayer és társaik | kevés magyar bank | — | Egy tracker szerint 175 magyar bankból kb. 19 érhető el legalább egy aggregátoron át. |

**Mi kell hozzá (a tulajdonos teendői):**
1. **Szolgáltató kiválasztása.** Kérjünk ajánlatot legalább a Salt Edge-től és az Enable Bankingtől.
   - Kell: a pontos magyar banklista (OTP, K&H, MBH, Erste, Raiffeisen, UniCredit, CIB) vállalati és egyéni vállalkozói számlákra.
   - Kell: ár havi kapcsolatonként.
   - Kell: a hozzájárulás érvényességi ideje.
2. **Szerződés és adatfeldolgozói szerződés (DPA)** a szolgáltatóval.
3. **Jogi kérdés az ügyvédnek:**
   - melyik modellben működünk (a szolgáltató engedélye alatt, ügynökként vagy partnerként), és kell-e ehhez bármilyen MNB-bejelentés az InvoHub részéről;
   - az adatkezelési tájékoztató és az ÁSZF frissítése, mert a banki tranzakció személyes és pénzügyi adat.
4. **A szolgáltató API-kulcsait a tulajdonos adja hozzá a Vercelhez.** Az ügynökök kulcsot nem kezelnek.

**Technikai terv (ha megvan a szolgáltató):**
- **Szolgáltató-független réteg** a `lib/bank/providers/<szolgáltató>.ts` fájlokban, egy közös interfész mögött. Így a szolgáltató cserélhető, és az első fejlesztés mock szolgáltatóval is mehet.
  ```
  listInstitutions(country) · startConsent(institution, redirectUrl)
  completeConsent(callbackParams) · listAccounts(connection)
  fetchTransactions(account, since) · revoke(connection)
  ```
- **Adatbázis (hozzáadó):**
  - `bank_connection`: szolgáltató, hozzájárulás-azonosító, lejárat, állapot, számlázási fiók;
  - `bank_account`;
  - a `bank_transaction` újrahasználva, `source = file | provider` mezővel.
  - A szolgáltatói tokenek titkosítva tárolódnak, ugyanazzal a mintával, mint a NAV-hitelesítő adatok.
- **Napi cron:** a meglévő Vercel cronok mellett szinkronizál.
  - Hibánál riaszt (a #112 cron-napló mintájára).
  - A hozzájárulás lejárta előtt 7 nappal értesíti a felhasználót, hogy újítsa meg.
- **Biztonsági átnézés** a launch-feltétel szerint, mielőtt bármi élesben szolgáltatóhoz csatlakozik.
- **Marketing:** amíg ez nincs kész és nem ment át az ellenőrzésen, a weboldal nem ígér banki összekötést.

**Becsült munka:**
- a szolgáltatói réteg mock szolgáltatóval: 1 szelet;
- egy valódi szolgáltató bekötése tesztkörnyezetben: 1 szelet;
- a hozzájárulás-kezelő felület és a napi cron: 1 szelet.

## 4. Harmadik lépcső: saját MNB AISP-engedély (most nem javasolt)

**Mi kell hozzá** (az MNB útmutatói alapján, ügyvéddel ellenőrizendő):
- nyilvántartásba vétel az MNB-nél kizárólag számlainformációs szolgáltatást nyújtó vállalkozásként, a pénzforgalmi szolgáltatásokról szóló törvény és az EBA-iránymutatások szerint;
- szakmai felelősségbiztosítás vagy azzal egyenértékű garancia;
- MNB eljárási díj;
- belső szabályzatok: biztonság, incidenskezelés, adatvédelem;
- eIDAS minősített tanúsítványok (QWAC/QSeal) a bankok PSD2-felületeihez;
- bankonkénti bekötés és karbantartás;
- folyamatos MNB-adatszolgáltatás.

**Előny:** nincs közvetítő díj, teljes kontroll.
**Hátrány:** hónapokig tartó eljárás, jogi és biztonsági költség, saját felelősség.

A Számlázz.hu ezt választotta. Akkor érdemes elővenni, ha a szolgáltatói díjak már nagyobbak, mint a saját engedély fenntartása.

## 5. Javasolt sorrend

1. **Most:** a kivonatfájl-import a párosítással és az ellenőrzési sorral, 3 szeletben, külön PR-okban (lásd a `docs/loop-queue.md` 2. fázisát).
2. **Közben a tulajdonos:** ajánlatot kér a Salt Edge-től és az Enable Bankingtől, és ügyvédi választ kap a 3. lépcső jogi kérdésére.
3. **Utána:** élő kapcsolat a választott szolgáltatóval, mock szolgáltatóval kezdve. A jogi és szerződéses rész lezárásáig csak a tulajdonos fiókjában kapcsolható be.

## Források (2026-12-04)

- [Open Banking Tracker: magyar bankok és aggregátorok](https://www.openbankingtracker.com/providers/country/hu)
- [Salt Edge: magyar lefedettség](https://www.saltedge.com/products/account_information/coverage/hu)
- [Enable Banking: Open Banking Specifics in Hungary](https://enablebanking.com/docs/markets/hu/) és [GYIK](https://enablebanking.com/docs/faq)
- [GoCardless Bank Account Data](https://gocardless.com/bank-account-data) és [a Mollie-felvásárlás GYIK-je](https://support.gocardless.com/hc/en-au/articles/24187025310620-Mollie-to-acquire-GoCardless-Customer-FAQs)
- [Salt Edge blog: Billingo és Salt Edge (2020)](https://blog.saltedge.com/billingo-salt-edge-open-banking/)
- [Számlázz.hu: Autokassza bankintegráció](https://szamlazz.hu/autokassza-bank-integration)
- [MNB: Registration of the activity of enterprises providing solely account information services](https://www.mnb.hu/letoltes/registration-of-the-activity-of-enterprises-providing-solely-account-information-services.pdf)
- [MNB: szakmai felelősségbiztosítás (5/2018 ajánlás)](https://www.mnb.hu/letoltes/5-2018-szakmai-felelossegbiztositas.pdf)
- [MNB: pénzforgalmi intézmények engedélyezése](https://www.mnb.hu/letoltes/penzforgalmi-intezmenyek-tevekenysegenek-engedelyezese.pdf)
