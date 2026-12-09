# Funkciólista, javasolt előfizetések és Stripe-bekötés (2026-12-05)

Státusz: **javaslat**. Az árak az owner döntésére várnak. A versenytársak
aktuális árait (Számlázz.hu, Billingo) a saját árlapjukon kell ellenőrizni,
a keresés nem adott megbízható 2026-os számokat. Marketingben csak az a
funkció szerepelhet, ami élesben van (CLAUDE.md). Minden más legfeljebb
„hamarosan”.

## 1. Funkciólista

### Élesben (main)
- **Bizonylatok:**
  - számla, díjbekérő, előlegszámla, nyugta
  - sztornó, helyesbítő
  - folyamatos sorszámozás
- **NAV Online Számla:** beküldés (demo/test/production módok).
- **Kiküldés:**
  - PDF, e-mail küldés, szerkeszthető e-mail-szövegek
  - fizetési emlékeztetők
- **Törzsadatok és számlázás:**
  - partner- és terméktörzs
  - devizás számla MNB-árfolyammal
  - AAM/TAM/fordított adózás kezelése
- **Áttekintés és adatkezelés:**
  - vezérlőpult (kintlévőség, teendők)
  - tömeges feltöltés, adatexport
- **Fiók és csapat:**
  - több számlázófiók
  - hozzáférési szerepek (tulajdonos, adminisztrátor, könyvelő, megtekintő)
- **Fejlesztőknek:** fejlesztői API (v1) API-kulcsokkal, dokumentációval.
- **Fizetés:** Barion fizetési link a számlán.
- **Nyelv:** magyar és angol felület.

### Megépítve, jóváhagyásra vár (még nem éles)
- **Számlázás és NAV:**
  - végszámla előleglevonással
  - NAV visszaolvasás és XSD-ellenőrzés
  - NAV adómentességi kódok javítása (AHK, KBAET, EUFAD37)
- **AI-asszisztens:** kérdez-felel, piszkozatok, megerősítéses módosítások.
- **Saját logó** a számlán (SVG-átalakítással).
- **Partnerek automatikus mentése** számlakiállításkor.
- **Bank:** bankkivonat-import (CSV, camt.053) és fizetés-párosítás
  emberi jóváhagyással.
- **Nyelvek:**
  - OSS-kulcsok
  - német, francia és spanyol számlanyelv
  - arab, perzsa, spanyol és orosz felület
- **Webshop W1:** rendelésből számlapiszkozat API-n.

### Tervezett
- **Webshop és súgó:**
  - WooCommerce-bővítmény, később Shopify, UNAS, ShopRenter
  - API- és bővítménydokumentáció
  - videós súgó (15 videó)
- **AI-asszisztens:** felső AI-mező, mentett chatek, DigitalConto GYIK-tudás.
- **Partnerek:** egységes partnerkereső, InvoHub-profilok a keresésben
  (ügyvédi jóváhagyás után).
- **Későbbi fázisok:** EV adókalkulátor (3. fázis), NAV M2M bevallás
  (4. fázis).

## 2. Javasolt előfizetések

A havidíjak nettó árak, 27% ÁFA jön rájuk. Éves fizetésnél 2 hónap ingyen.

| | **Ingyenes** | **Alap** | **Pro** | **Üzlet** |
|---|---|---|---|---|
| Havidíj | 0 Ft | 2 990 Ft | 5 990 Ft | 11 990 Ft |
| Éves díj | – | 29 900 Ft | 59 900 Ft | 119 900 Ft |
| Számla, nyugta, díjbekérő | 15 db/hó | korlátlan | korlátlan | korlátlan |
| NAV-beküldés | ✓ (kötelező, mindig benne) | ✓ | ✓ | ✓ |
| PDF, e-mail küldés | ✓, InvoHub-jelzéssel | ✓, jelzés nélkül | ✓ | ✓ |
| Saját logó, sablonok | – | ✓ | ✓ | ✓ |
| Fizetési emlékeztetők | – | ✓ | ✓ | ✓ |
| Devizás számla | ✓ | ✓ | ✓ | ✓ |
| Felhasználók (+ könyvelő mindig ingyen) | 1 | 2 | 5 | korlátlan |
| Számlázófiókok (cégek) | 1 | 1 | 3 | 10 |
| Tömeges feltöltés, adatexport | export | ✓ | ✓ | ✓ |
| Bankkivonat-párosítás* | – | – | ✓ | ✓ |
| AI-asszisztens* | 20 üzenet/hó | 100 üzenet/hó | 500 üzenet/hó | 2 000 üzenet/hó |
| Fejlesztői API | – | – | ✓ | ✓, magasabb limit |
| Webshop-bővítmény* | – | – | 1 bolt | 5 bolt |
| Támogatás | GYIK, súgó | e-mail | e-mail, gyorsabb | kiemelt |

\* Még nem éles funkció. A sorát csak akkor mutatjuk az árlapon, amikor a
funkció átment a launch gate-en. Addig „hamarosan” jelzést kap, vagy nem
látszik.

Alapelvek:
- **Az ingyenes csomag tényleg használható.** A NAV-beküldés mindig
  benne van, mert jogilag kötelező. A korlát a havi darabszám, nem
  a megfelelőség.
- **A könyvelői hozzáférés mindig ingyenes.** Ez a könyvelőkön keresztüli
  terjedést segíti.
- **Béta-felhasználók:** az első 6 hónapban maradnak a jelenlegi ingyenes
  hozzáférésen (grandfathering), utána legalább 30 nappal korábban kapnak
  értesítést.
- **Limit elérésekor** a már elkészült bizonylat soha nem vész el. Új
  bizonylatot csak a következő hónapban, vagy csomagváltás után lehet
  kiállítani. A sztornó és a helyesbítő MINDIG kiállítható, mert jogi
  kötelezettség.

## 3. Stripe-bekötés (műszaki terv)

- **Stripe Billing:**
  - Product és Price párok: Alap, Pro és Üzlet, havi és éves áron, HUF-ban.
  - Előfizetés Stripe Checkouttal (`mode: subscription`), kezelés a Stripe
    Customer Portalon (kártyacsere, lemondás, csomagváltás).
- **Webhook** (`app/api/stripe/webhook+api.ts`):
  - Kezelt események: `checkout.session.completed`,
    `customer.subscription.created/updated/deleted`, `invoice.paid`,
    `invoice.payment_failed`.
  - Ellenőrzi a Stripe-aláírást, és eseményazonosító alapján csak egyszer
    dolgoz fel egy eseményt (`stripe_event` tábla).
- **Adatmodell** (csak bővítő migráció):
  - `subscription` tábla: account, Stripe customer/subscription id, csomag,
    státusz, időszak vége.
  - `stripe_event` tábla.
- **Jogosultságok:**
  - `lib/billing/plans.ts` írja le a csomagokat és a limiteket, egy helyen.
  - `lib/billing/entitlements.ts` dönti el, hogy egy funkció vagy egy új
    bizonylat engedélyezett-e.
  - Szerveroldalon is ellenőrizzük, nem csak a felületen.
- **Felület:**
  - Beállítások → „Előfizetés” oldal: jelenlegi csomag, felhasználás (pl.
    „8/15 számla ebben a hónapban”), csomagváltás gomb.
  - Előbb a Claude Design vásznon tervezzük meg.
- **Magyar számla az előfizetési díjról.** A Stripe saját nyugtája NEM
  magyar számla. Minden `invoice.paid` eseményre az InvoHub üzemeltetője
  a saját InvoHub-fiókjából állít ki NAV-ba beküldött számlát. A legjobb,
  ha ezt automatikusan, a saját API-nkon keresztül teszi. EU-s céges
  vevőnél fordított adózás jár, közösségi adószám-ellenőrzéssel. Ez
  **adós és jogi jóváhagyáshoz kötött**.
- **Kulcsok:**
  - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` és a Price ID-k.
  - Ezeket az owner állítja be a Vercelen. Az agentek soha nem írnak be
    és nem commitolnak kulcsot.
  - Fejlesztés csak Stripe **test mode**-ban.
- **Tesztek:**
  - webhook-aláírás
  - ismételt esemény
  - csomagváltás
  - lejárt kártya, payment_failed után türelmi idő
  - limit-ellenőrzés
  - sztornó limit felett is
- **Jóváhagyások élesítés előtt:**
  - **ÁSZF** módosítása fizetős csomagokra (ügyvéd).
  - **Adós jóváhagyás:** az előfizetési díj számlázása.
  - **Marketing:** az árlap csak élő funkciókkal jelenhet meg.

## 4. Nyitott kérdések az ownernek

1. **Árak:** jók a javasolt összegek és a limitek? Különösen az ingyenes
   csomag 15 bizonylat/hó.
2. **Számlázó cég:** ki állítja ki az előfizetési díjról a számlát? Melyik
   cég az üzemeltető, és mi a cégadat?
3. **Béta-felhasználók:** maradjon a 6 hónap grandfathering?
4. **Fizetési módok:** maradjon a Stripe-kártya, vagy a Barion is kell az
   előfizetéshez?
