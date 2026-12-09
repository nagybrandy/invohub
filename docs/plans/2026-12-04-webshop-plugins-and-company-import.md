# Webshop-pluginok (WordPress/WooCommerce és társai) és a cégadatok automatikus importja (terv, 2026-12-04)

Tulajdonosi kérés (2026-12-04):
- Mindenképpen legyen **WordPress-plugin**.
- Legyenek meg a **legnépszerűbb webshopok** integrációi is.
- Az InvoHub **húzza be a vállalkozások adatait**, hogy alapból benne legyenek az appban.

**Rövid válasz:**
1. **WooCommerce (WordPress) plugin:** azonnal építhető. A szükséges alap már megvan: a külső `POST /api/v1/invoices` API API-kulccsal és idempotenciával (`app/api/v1/invoices+api.ts`, `lib/api-keys/`, `lib/api/idempotency`). Ez az első.
2. **Shopify, UNAS, ShopRenter:** a WooCommerce után következnek, ugyanarra az InvoHub-oldali végpontra építve. Mindegyikhez kell egy tulajdonosi fiók vagy partnerkapcsolat az adott platformnál.
3. **Cégadat-import, hogy alapból meglegyenek:** megoldható, de **jogszerű forrásból, nem képernyő-lekaparással (scraping)**. A részleteket a 2. fejezet írja le. Röviden:
   - a cégek adatai engedélyezett, tömeges cégadat-szolgáltatótól jönnek;
   - adószámra a NAV-ból jönnek az adatok (ez már működik);
   - az egyéni vállalkozók adatai csak egyedi lekérdezéssel kerülnek be, mert személyes adatok;
   - mindezt az ügyvéd erősíti meg.

---

## 1. Webshop-integrációk

### 1.1 Közös InvoHub-oldal (minden pluginhoz ugyanaz)

A plugin csak továbbítja a rendelést. A számla minden szabályát (kötelező adatok, ÁFA, sorszámozás, NAV-beküldés) az InvoHub kezeli, a meglévő `createInvoiceFromPayload` útvonalon.

- **Új végpont:** `POST /api/v1/webshop/orders`. API-kulccsal hívható.
  - Idempotenciakulcs: `<bolt-azonosító>:<rendelésszám>`. Ugyanaz a rendelés kétszer beküldve sem ad két számlát.
  - A válasz tartalmazza a számla azonosítóját, sorszámát, PDF-linkjét és NAV-állapotát.
- **Tiszta leképező:** a `lib/webshop/order-to-invoice.ts` alakítja a rendelést számlává, tesztekkel. Ezeket kezeli:
  - **Vevő:** magánszemély (B2C) vagy cég (B2B). B2B esetén a vevő adószámát a NAV-ból ellenőrzi és kiegészíti.
  - **Tételek:** termékek, szállítási díj, kuponok és kedvezmények.
  - **Pénzügyi adatok:**
    - termékenkénti ÁFA-kulcs;
    - deviza;
    - fizetési mód;
    - teljesítési dátum.
  - **Fizetettség:** kártyás vagy online fizetésnél „fizetve” jelölés.
- **Elv: bizonytalan számla soha nem véglegesítődik automatikusan** (ugyanaz az elv, mint a banki párosításnál). Csak a következő rendelés lesz automatikusan végleges számla:
  - magyar vevő;
  - minden tételnek ismert, magyar ÁFA-kulcsa van;
  - B2B vevő esetén érvényes adószám.

  Minden más **piszkozat** lesz egy „Webshopból érkezett, ellenőrizendő” listában. Például:
  - EU-s magánszemély vevő: ehhez az OSS-kulcsok kellenek, ez külön, jóváhagyásra váró tétel;
  - harmadik országba szóló rendelés;
  - ismeretlen ÁFA-kulcs;
  - hiányzó cím.
- **Visszatérítés vagy törlés:** v1-ben csak értesítés („a #1234 rendelést visszatérítették, sztornózd a számlát”). Automatikus sztornót nem csinálunk, mert NAV-érintett. A tulajdonos jóváhagyásával később jöhet.
- **Adatbázis (csak hozzáadó módosítás):**
  - `webshop_connection`: platform, bolt URL, API-kulcs hivatkozás, beállítások, állapot;
  - `webshop_order_link`: rendelés ↔ számla, egyedi a (kapcsolat, rendelésszám) párra.
- **API-kulcs jogosultsága:** a mai API-kulcsoknak nincs jogosultsági köre (scope). Kell egy szűk kör: `webshop:orders`. Ez csak rendelést küldhet be, mást nem olvashat. Ezt a biztonsági átnézés is ellenőrzi.
- **NAV:** a webshopos számla ugyanazon a meglévő NAV-útvonalon megy, mint a kézi. Az ügynökök és a CI csak `test`/demo módot használnak.

### 1.2 WordPress / WooCommerce plugin (első)

- **Hol:** a monorepóban, az `integrations/woocommerce/` könyvtárban (PHP, GPL-licenc, ahogy a WordPress.org megköveteli). Telepíthető ZIP is készül belőle.
- **Beállítások oldal:**
  - InvoHub API-kulcs;
  - melyik rendelésállapotnál készüljön számla („Feldolgozás alatt” vagy „Teljesítve”);
  - automatikus vagy kézi gombos számlázás;
  - teszt mód (InvoHub demo/teszt).
- **Pénztár (checkout):**
  - „Cégként vásárolok” jelölő, adószám és cégnév mezővel;
  - az adószámot az InvoHub ellenőrzi a NAV-nál, és kitölti a hivatalos nevet és címet.
- **Rendelés és fiók:**
  - a számla PDF-linkje megjelenik a rendelés adminfelületén, a vásárlónak küldött e-mailben és a „Fiókom → Rendelések” oldalon;
  - kézi „Számla újraküldése” gomb.
- **Technikai feltételek:**
  - kompatibilis a WooCommerce HPOS-szal (az új rendeléstárolással);
  - háttérben küld (Action Scheduler), újrapróbálással, hogy a pénztár ne lassuljon;
  - naplózás az admin felületen.
- **Tesztek:**
  - PHPUnit és `wp-env` a pluginhoz;
  - jest az InvoHub-oldali leképezőhöz és végponthoz;
  - egy végponttól végpontig tartó próba demo módban.
- **Megjelenés:** először ZIP-ként a saját oldalunkról, aztán a WordPress.org pluginkönyvtárban. Ehhez a tulajdonos WordPress.org-fiókja kell, és a könyvtár saját átnézése.

### 1.3 További webshopok (a WooCommerce után, ebben a sorrendben)

A sorrend javaslat. A valós magyar piaci részesedést a tulajdonos ellenőrizze, mert ehhez nem találtam független statisztikát.

| Platform | Hogyan | Tulajdonosi teendő |
|---|---|---|
| **Shopify** | Shopify-app (OAuth, `orders/paid` webhook, kötelező GDPR-webhookok). Az InvoHub API-ján fut, nem kell külön szerver. | Shopify Partner-fiók és az app beküldése a Shopify-átnézésre |
| **UNAS** | Az UNAS API-ján rendelés-lekérdezés vagy webhook, az InvoHub oldalán. | Partnerkapcsolat és API-hozzáférés az UNAS-tól (ellenőrizendő) |
| **ShopRenter** | A ShopRenter API-ján, ugyanígy. | Partnerkapcsolat és API-hozzáférés (ellenőrizendő) |
| PrestaShop, Magento (Adobe Commerce) | Modul, ha a felhasználók kérik. | — |

A versenytársaknál ez alapelvárás:
- a Számlázz.hu-nak hivatalos Shopify-appja és Magento-modulja van;
- a Billingónak WooCommerce-bővítménye van;
- harmadik féltől is van Shopify-app mindkettőhöz.

### 1.4 Marketing

Amíg egy integráció nincs kiadva és nem ment át az ellenőrzésen, a weboldal nem ígérheti. Legfeljebb „hamarosan” jelleggel szerepelhet, a CLAUDE.md szerint.

---

## 2. Cégadatok automatikus importja („alapból legyenek benne”)

### 2.1 Ami már megvan

- Adószámra a NAV `queryTaxpayer` megadja a hivatalos nevet és címet (`lib/company/lookup-server.ts`).
- A `company_directory` tábla **közös gyorsítótár** minden fióknak (`lib/company/directory.ts`). Amit egyszer bárki lekérdezett, az legközelebb azonnal megvan.
- A névkereséshez van egy csatlakozási pont (`lib/company/search.ts`). Ma csak OpenCorporates-kulccsal kapcsol be, és az nem ad adószámot.

### 2.2 Miért nem képernyő-lekaparás (scraping)

- **e-cégjegyzék:** az ingyenes céginformáció tájékoztató jellegű, és kifejezetten nem terjed ki arra, hogy valaki a nyilvántartás összes vagy nagy részének adatát megszerezze. Tömeges újrafelhasználásra a Céginformációs Szolgálattal szerződött szolgáltatók adnak licencet (ilyen a CompanyWall, és ilyen az Opten, a Céginformáció.hu és a Bisnode/D&B is).
- **Egyéni vállalkozók nyilvántartása (NAV):** csak egyenként, nyilvántartási számra vagy adószámra kereshető. Tömeges letöltést nem találtam. A NAIH szerint ezek az adatok közérdekből nyilvánosak, de **személyes adatok maradnak**. Tömeges begyűjtésük és más célú felhasználásuk GDPR-kockázat (célhoz kötöttség).
- A lekaparás sértheti az oldalak felhasználási feltételeit. IP-tiltást, jogi és hírnévkockázatot is hoz, ráadásul a lekapart adat elavul.

A kérés jogszerű megfelelője: **licencelt tömeges adatforrás + NAV-lekérdezés + közös könyvtár**. Így a vállalkozások valóban „alapból benne vannak” az appban.

### 2.3 Megoldás

1. **Közös cégkönyvtár, előre feltöltve (cégek):**
   - Egy engedélyezett hazai cégadat-szolgáltató tömeges adatát éjszakai feladat tölti be a `company_directory` táblába: név, adószám, székhely, státusz, cégjegyzékszám, a változásokkal frissítve.
   - Szolgáltatójelölt: Opten, Céginformáció.hu, CompanyWall, Bisnode/D&B. Ehhez ajánlat és szerződés kell.
   - Szolgáltató-független réteg: `lib/company/providers/<szolgáltató>.ts`, egy mock szolgáltatóval kezdve, ugyanúgy, mint a banki tervben.
2. **Egyéni vállalkozók:**
   - Csak akkor kerülnek a könyvtárba, ha valaki rákeres az adószámukra (NAV), vagy ha a licencelt szolgáltató szerződése és az ügyvéd kifejezetten engedi.
   - A felhasználók által begépelt magáncímek nem kerülnek a közös könyvtárba.
3. **Feltöltés a meglévő adatokból (költség nélkül, most):** egy háttérfeladat lekérdezi a NAV-nál a fiókok meglévő partnereinek és a webshopos B2B vevőknek az adószámát. Napi limittel fut, és csak cégeket ír be.
4. **Felület:**
   - A partnermezőben (és az AI-asszisztensnél) gépelés közben kínálja a könyvtár találatait: név, adószám, székhely.
   - Egy kattintás: „Hozzáadás partnerként”.
   - A partnerlistába csak az kerül, akit a felhasználó ténylegesen használ. Így nem kap minden fiók százezres, kéretlen partnerlistát, ami adatvédelmileg is jobb.
5. **Adatvédelem:**
   - Az adatkezelési tájékoztatóban szerepel a forrás és a cél.
   - Kérésre törlés vagy kizárás (opt-out) a közös könyvtárból.
   - Az ügyvéd megerősíti az egyéni vállalkozói részt.

### 2.4 Tulajdonosi teendők

- Ajánlatot kérni legalább két cégadat-szolgáltatótól: tömeges adat és API, napi frissítés, ár, újrafelhasználási feltételek SaaS-ban.
- Az ügyvédnek feltenni az egyéni vállalkozói adatok kérdését (2.2 és 2.3/2).
- A szolgáltató API-kulcsát a tulajdonos maga adja hozzá a Vercelhez. Az ügynökök kulcsot nem kezelnek.

---

## 3. Szeletek (1 szelet = 1 PR, egyszerre egy ügynök)

**Webshop:**
1. **W1:** InvoHub-oldal: `webshop:orders` kulcskör, additív séma, tiszta leképező, `POST /api/v1/webshop/orders`, ellenőrizendő-lista. *(NAV-érintett számlakészítés: jóváhagyásra váró PR.)*
2. **W2:** WooCommerce-plugin MVP: beállítások, automatikus vagy kézi számlázás, háttérküldés, PDF-link. ZIP-telepítés.
3. **W3:** WooCommerce: pénztári adószám-mező NAV-ellenőrzéssel, e-mail és „Fiókom” link, értesítés visszatérítéskor.
4. **W4:** WordPress.org-beküldés (a tulajdonos fiókjával).
5. **W5:** Shopify-app (a tulajdonos Partner-fiókja után).
6. **W6:** UNAS és ShopRenter (a partnerkapcsolat után).

**Cégadat:**
1. **C1:** a könyvtár feltöltése a meglévő partnerek adószámaiból (NAV, napi limit). Az ügynökök demo/teszt módban futtatják, az éles futást a tulajdonos indítja.
2. **C2:** szolgáltató-független cégadat-réteg mock szolgáltatóval, éjszakai importfeladat, csak cégek.
3. **C3:** partnermező: könyvtárkeresés gépelés közben, „Hozzáadás partnerként”, opt-out.
4. **C4:** a választott valódi szolgáltató bekötése (szerződés és kulcs után).

## Források (2026-12-04)

- [Országgyűlés infojegyzet: a cégnyilvántartás (2017)](https://parleu2024.parlament.hu/documents/10181/1202209/Infojegyzet_2017_21_cegnyilvantartas.pdf/f6531f26-6a33-4724-b2e2-bc611844d00e)
- [CompanyWall: adathasználati engedély (Céginformációs Szolgálat-szerződés)](https://www.companywall.hu/Home/Licence)
- [NAV: egyéni vállalkozók nyilvántartása](https://nav.gov.hu/ugyfeliranytu/vallalkozoknak/indulo-vallalkozas/egyeni-vallalkozok-nyilvantartasa)
- [NAIH-2018-5233 állásfoglalás (egyéni vállalkozói adatok)](https://www.naih.hu/files/NAIH-2018-5233-4-V.pdf)
- [Evectv. (2009. évi CXV. törvény)](https://njt.jog.gov.hu/jogszabaly/2009-115-00-00)
- [Számlázz.hu hivatalos Shopify-app](https://apps.shopify.com/szamlazz-hu-1)
- [SzámlaMester Shopify-app (Számlázz.hu / Billingo)](https://apps.shopify.com/szamlamester)
- [Számlázz.hu Magento-modul](https://commercemarketplace.adobe.com/itegration-m2-szamlazz-hu.html)
- [WordPress.org: „szamlazo” címkés pluginok](https://he.wordpress.org/plugins/tags/szamlazo/)
