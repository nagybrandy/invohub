# ÁSZF- és adatkezelési tájékoztató-módosítások – TERVEZET – ügyvédi jóváhagyásra

> **TERVEZET – ügyvédi jóváhagyásra.** Ezt a szöveget nem jogász készítette
> (AI-ügynök írta a kód és a tulajdonosi döntések alapján). Nem jogi tanács,
> és nem végleges. Közzététel, élesítés vagy felhasználói értesítés előtt
> magyar ügyvédnek, és ahol releváns, adatvédelmi tisztviselőnek (DPO) jóvá
> kell hagynia. Minden `[KITÖLTENDŐ]` és `[ellenőrizendő]` jelölés nyitott
> pont. A jogszabályhelyekre tett hivatkozások csak irányt mutatnak, és
> ellenőrizni kell őket.

> **Állapot 2026-12-08:** a béta-időszakra szóló végleges ÁSZF, impresszum és
> adatkezelési tájékoztató a `lib/legal-content.ts`-ben van, a cégadatok a
> `lib/legal/provider.ts`-ben. Ez a fájl a fizetős csomagok, a partnerkereső-
> profilok és a Stripe szövegeinek tartaléka: akkor kerül át az ÁSZF-be, amikor
> ezek a funkciók élesednek.

- **Szolgáltató / adatkezelő:** DigitalConto Kft. (cégadatok: `[KITÖLTENDŐ]`)
- **Szolgáltatás:** InvoHub, www.invohub.hu. A jogi oldalak címe `/aszf` és `/adatkezeles`.
- **Kódállapot, amelyből a tervezet készült:** `origin/main` `a749e10`, 2026-12-05.
- **Dátum:** 2026-12-05

---

## 0. Kiinduló állapot és beillesztési javaslat

A két oldal (`app/aszf.tsx`, `app/adatkezeles.tsx`) csak a
`components/marketing/LegalPage.tsx` komponenst rendereli. A tényleges szöveg
a **`lib/legal-content.ts`** fájlban van: `documents.hu.terms` és
`documents.hu.privacy`, `{ heading, body }` párok listájaként. A jelenlegi
tartalom váz, ma is „JOGI TERVEZET” jelöléssel fut, és ez a dátum áll rajta:
„Tervezet – 2026. szeptember 11.”.

**Jelenlegi ÁSZF (hu):**

- Felülvizsgálati figyelmeztetés
- 1. Szolgáltató és hatály
- 2. Fiók és szolgáltatás
- 3. Számlázás, NAV és felelősség
- 4. Megszűnés és panaszkezelés

**Jelenlegi adatkezelési tájékoztató (hu):**

- Felülvizsgálati figyelmeztetés
- 1. Adatkezelő
- 2. Kezelt adatok és célok
- 3. Jogalap, megőrzés és címzettek
- 4. Érintetti jogok

A jelenlegi tájékoztató **nem említi** ezeket:

- a Stripe-ot;
- az AI-asszisztenst és az OpenAI-t;
- a partnerkeresőt;
- a cégadatbázist (a NAV-ból gyorsítótárazott adózói adatokat).

**Javasolt új számozás.** A meglévő bekezdések szövegét itt nem írjuk át,
csak a számuk változik.

| ÁSZF | Adatkezelési tájékoztató |
|---|---|
| 1. Szolgáltató és hatály (DigitalConto Kft. adataival kitöltve) | 1. Adatkezelő |
| 2. Fiók és szolgáltatás (lásd 1.1) | 2. Kezelt adatok és célok |
| 3. Számlázás, NAV és felelősség | 3. Jogalap, megőrzés és címzettek (+ 3.1 Adatfeldolgozók és címzettek, ÚJ) |
| **4. Csomagok, díjak és fizetés (ÚJ)** | **4. Partnerkereső és cégadatbázis (ÚJ)** |
| **5. Partnerkereső és InvoHub-profilok (ÚJ)** | **5. Előfizetés és fizetés – Stripe (ÚJ)** |
| 6. Megszűnés és panaszkezelés (a régi 4.) | **6. AI-asszisztens (ÚJ)** |
| 7. Később: élő bankkapcsolat, fizetési oldal (helyőrző, nem közzéteendő) | 7. Érintetti jogok (a régi 4.) |
| | 8. Később: élő bankkapcsolat, fizetési oldal (helyőrző, nem közzéteendő) |

**Technikai megjegyzés a beépítéshez** (külön PR, nem ebben a változtatásban):

- A `body` mező ma egyetlen bekezdés, nem tud listát vagy táblázatot. Az
  alpontok (4.1, 4.2 …) ezért legyenek külön `{ heading, body }` bejegyzések,
  vagy bővíteni kell a formátumot.
- Az `updated` mezőt át kell írni: „Tervezet – 2026. december 5.”.
- Az angol (`en`) változat ma egyetlen „Scope” bekezdés. Az angol fordítás a
  magyar szöveg jóváhagyása után készüljön el.

---

## 1. ÁSZF – fizetős csomagok

### 1.1 Csere a 2. pontban (Fiók és szolgáltatás)

**Törlendő mondat:**

> „A szolgáltatás funkcióit, díjait, próbaidejét, támogatási szintjét és
> rendelkezésre állását a végleges kereskedelmi feltételekben kell rögzíteni.”

**Helyette:**

> A csomagokat, a díjakat és a fizetés szabályait a 4. pont tartalmazza. A
> csomagokba tartozó funkciók aktuális listája a www.invohub.hu árlapján
> található. Az árlap ezen ÁSZF mellékletének minősül
> `[ellenőrizendő: melléklet vagy hivatkozás]`. Az InvoHub szolgáltatást
> vállalkozások (gazdasági társaságok, egyéni vállalkozók és más
> adóalanyok) részére, gazdasági tevékenységük körében nyújtjuk
> `[ellenőrizendő: fogyasztói kérdés, lásd 6. pont, Q1]`.

*Indoklás:* a funkciólistát nem érdemes az ÁSZF-be égetni. A CLAUDE.md
szabálya szerint nyilvánosan csak élő, a launch gate-en átment funkció
szerepelhet. A bankkivonat-párosítás, a webshop-bővítmény és az
AI-asszisztens még nem általánosan élő. Ha az árlap a melléklet, az ÁSZF-et
nem kell minden funkcióindításkor módosítani.

### 1.2 ÚJ 4. pont – Csomagok, díjak és fizetés

**4.1 Csomagok és díjak**

> Az InvoHub az alábbi csomagokban vehető igénybe. A díjak nettó összegek,
> amelyekre 27% áfa jön.
>
> | Csomag | Havi díj (nettó) | Éves díj (nettó) | Bruttó havi / éves (tájékoztató) |
> |---|---|---|---|
> | Ingyenes | 0 Ft | – | 0 Ft |
> | Alap | 2 990 Ft | 29 900 Ft | 3 797 Ft / 37 973 Ft |
> | Pro | 5 990 Ft | 59 900 Ft | 7 607 Ft / 76 073 Ft |
> | Üzlet | 11 990 Ft | 119 900 Ft | 15 227 Ft / 152 273 Ft |
>
> - Az éves díj a havi díj tízszerese.
> - Az Ingyenes csomagban naptári hónaponként (Europe/Budapest időzóna
>   szerint) legfeljebb 15 bizonylat állítható ki. Ebbe a számla, a
>   díjbekérő, az előlegszámla és a nyugta együtt számít bele. A sztornó és
>   a helyesbítő számla nem számít bele.
> - A fizetős csomagokban a havi bizonylatszám nem korlátozott.
> - A NAV Online Számla adatszolgáltatás minden csomagnak része, az
>   Ingyenesnek is.
> - A felhasználók és a számlázófiókok számát, valamint a csomagonkénti
>   további korlátokat az árlap tartalmazza.
> - A mobilalkalmazásokban nincs alkalmazáson belüli vásárlás. Az
>   előfizetést a webes felületen lehet kezelni.

`[ellenőrizendő: a bruttó összeg kerekítése. A Stripe Checkout jelenleg NEM
számít fel áfát, és nem kér számlázási címet vagy adószámot (kódállapot).
Élesítés előtt javítani kell, lásd 7. pont.]`

**4.2 Díjfizetés**

> - A díj bankkártyával fizethető, a Stripe fizetési szolgáltató
>   (Stripe Payments Europe Ltd. `[ellenőrizendő: a szerződő Stripe-entitás]`)
>   rendszerén keresztül.
> - A kártyaadatokat a Felhasználó közvetlenül a Stripe fizetőoldalán adja
>   meg. Az InvoHub a teljes kártyaszámot nem látja és nem tárolja.
> - A díj a választott (havi vagy éves) időszakra előre esedékes, forintban.
> - A fizetésre a Stripe saját feltételei is vonatkoznak.

**4.3 Automatikus megújítás**

> - A fizetős előfizetés az időszak végén automatikusan megújul, azonos
>   hosszúságú időszakra.
> - A megújításkor a Stripe a tárolt kártyát terheli.
> - Ez addig tart, amíg a Felhasználó az előfizetést le nem mondja.
> - A következő terhelés napját az InvoHub a Beállítások → Előfizetés
>   oldalon mutatja.

`[ellenőrizendő: kell-e az éves megújítás előtt külön emlékeztető e-mail.
B2B-ben nem biztos, hogy kötelező, de javasolt.]`

**4.4 Lemondás**

> - Az előfizetés bármikor lemondható az „Előfizetés kezelése” gombbal. A
>   gomb a Stripe ügyfélportálját nyitja meg.
> - Lemondhatja a fióktulajdonos, és a fiók adminisztrátor jogú
>   felhasználója is.
> - A lemondás a már kifizetett időszak végén lép hatályba. Addig a
>   fizetős csomag elérhető.
> - A fennmaradó időszakra nincs időarányos visszatérítés
>   `[ellenőrizendő]`.
> - Az időszak végén a fiók az Ingyenes csomagra kerül.
> - A fiók adatai és a kiállított bizonylatok megmaradnak.

**4.5 Csomagváltás**

> - Csomagot váltani és fizetési időszakot (havi/éves) módosítani a Stripe
>   ügyfélportálon lehet.
> - Váltáskor a díjkülönbözetet a Stripe időarányosan számolja el: a régi
>   csomag fel nem használt idejét jóváírja, az új csomag hátralévő idejét
>   felszámítja.
> - Magasabb csomagra váltáskor az új csomag azonnal elérhető.
>
> `[ellenőrizendő a Customer Portal tényleges beállítása szerint:
> alacsonyabb csomagra azonnal vagy az időszak végén vált; a különbözetet
> azonnal terheli, vagy a következő számlán.]`

**4.6 A keret elérése**

> - A már kiállított bizonylat a keret elérésekor sem vész el, és nem válik
>   elérhetetlenné. Továbbra is megtekinthető, letölthető, elküldhető és
>   exportálható.
> - Az Ingyenes csomag havi keretének elérése után új számla, díjbekérő,
>   előlegszámla vagy nyugta a következő naptári hónapban, vagy fizetős
>   csomagra váltás után állítható ki.
> - Sztornó és helyesbítő számla a keret elérése után is mindig
>   kiállítható, mert kiállításuk jogszabályi kötelezettség. Ez a
>   Felhasználó által korábban kiállított bizonylatra vonatkozik.
> - A kiállított bizonylatok NAV-adatszolgáltatása nem áll le.

`[ellenőrizendő: mi történik, ha alacsonyabb csomagra váltáskor a
felhasználók vagy a számlázófiókok száma a keret fölött van. Ma nincs
kikényszerítve.]`

**4.7 Sikertelen fizetés**

> - Ha a terhelés sikertelen, a Stripe automatikusan újrapróbálja, és
>   e-mailben értesíti a Felhasználót. Az értesítés a Stripe-nál megadott
>   e-mail-címre megy.
> - Az első sikertelen terheléstől számított 7 napig (türelmi idő) a fizetős
>   csomag elérhető marad.
> - Ha a díj addig sem kerül kiegyenlítésre, a fiók az Ingyenes csomagra
>   kerül, amíg a fizetés nem rendeződik.
> - Az adatok és a kiállított bizonylatok ekkor sem vesznek el.

`[ellenőrizendő: a Stripe újrapróbálkozási ütemezése hosszabb is lehet 7
napnál. A kettőt össze kell hangolni, lásd 7. pont.]`

**4.8 Díjváltozás**

> - A Szolgáltató a díjakat módosíthatja. Erről legalább 30 nappal a
>   hatálybalépés előtt e-mailben és az alkalmazásban értesíti a
>   Felhasználót.
> - Az új díj a hatálybalépés utáni első megújítástól érvényes. Éves
>   előfizetésnél ez a következő éves időszak.
> - Ha a Felhasználó nem fogadja el az új díjat, a hatálybalépés előtt
>   költségmentesen lemondhatja az előfizetést (4.4 pont).

`[ellenőrizendő: B2B egyoldalú szerződésmódosítás, Ptk. 6:78. § és 6:102. §]`

**4.9 Béta-időszak**

> - Aki a fizetős csomagok bevezetése előtt regisztrált (béta-felhasználó),
>   2027. június 30-ig díjmentesen, korlátozás nélkül használhatja az
>   InvoHubot.
> - A béta-időszak végéről a Szolgáltató legalább 30 nappal előre, legkésőbb
>   2027. május 31-ig, e-mailben és az alkalmazásban értesít.
> - A béta-időszak után a fiók az Ingyenes csomagra kerül, hacsak a
>   Felhasználó nem választ fizetős csomagot.
> - Díj csak a Felhasználó kifejezett előfizetése után terhelhető.

`[ellenőrizendő: a kód ma mást csinál. A BILLING_GRANDFATHER_UNTIL a
regisztráció dátumához köt, és a határ előtt regisztrált fiókokat
határidő nélkül korlátlannak tekinti. Lásd 7. pont.]`

**4.10 Számla a díjról**

> - A díjról a DigitalConto Kft. magyar számlát állít ki minden sikeres
>   fizetés után, és azt a NAV Online Számla rendszerébe beküldi.
> - A számlát elektronikus úton kapja meg a Felhasználó. Az ÁSZF
>   elfogadásával a Felhasználó hozzájárul az elektronikus számla
>   alkalmazásához `[ellenőrizendő: Áfa tv. 175. §]`.
> - A Stripe által küldött nyugta vagy fizetési visszaigazolás nem minősül
>   számlának.
> - A számlához a Felhasználó köteles helyes számlázási adatokat (név, cím,
>   adószám) megadni.

`[ellenőrizendő:`
`- EU-s (nem magyar) adóalany vevő esetén fordított adózás, VIES-ellenőrzéssel;`
`- adós jóváhagyás szükséges (tax-gated);`
`- a számla kiállítása ma csak sorba kerül („pending” job), automatikusan nem készül el.]`

**4.11 Vállalkozói felhasználás, elállás**

> - A Felhasználó a szolgáltatást gazdasági tevékenysége körében veszi
>   igénybe.
> - A fogyasztókra vonatkozó elállási jog (45/2014. (II. 26.) Korm.
>   rendelet) ezért nem illeti meg.

**`[NYITOTT KÉRDÉS – ügyvéd döntse el, lásd Q1. Ha magánszemély is
regisztrálhat, ez a pont nem tartható így.]`**

### 1.3 Kiegészítés a 6. pontban (a régi 4., Megszűnés és panaszkezelés)

**Hozzáfűzendő mondat:**

> A fizetős előfizetés lemondására és a visszatérítésre a 4.4 pont
> irányadó. A fiók megszüntetése nem szünteti meg a kiállított bizonylatok
> jogszabályi megőrzési kötelezettségét: ezeket a Szolgáltató a kiállítás
> évének végétől számított 8 évig megőrzi.

---

## 2. Partnerkereső (InvoHub-profilok)

**Mi él már, és mi nem (kódállapot):**

- **Már él (PR 2):** a partnermező szerveroldali keresése a cégadatbázisban
  (`company_directory`, a NAV queryTaxpayer válaszaiból gyorsítótárazva) és
  pontos adószámra a NAV-ban.
- **Még nincs megépítve (PR 3):** más InvoHub-felhasználók céges profiljainak
  megjelenítése („InvoHub-felhasználók” csoport). PR 3 tulajdonosi és jogi
  jóváhagyáshoz kötött.
- **Következmény:** a cégadatbázis és a NAV-keresés már ma kezel személyes
  adatot (egyéni vállalkozók neve és címe a NAV nyilvános adataiból). Ezt az
  adatkezelési tájékoztatónak **már most** le kellene írnia.

**Védelmek a kódban** (`lib/partners/*`, specifikáció:
`docs/plans/2026-12-05-partner-autosave-and-search.md` 4–5. pont):

| Szabály | Érték |
|---|---|
| Megjelenített mezők | név, adószám, irányítószám, város, cím, ország. E-mail, telefon, bankszámla, számlázási e-mail, felhasználói azonosító és NAV-hozzáférés soha. |
| Láthatóság, cég (`taxMode` = tao/kiva) | alapértelmezetten látható (opt-out) |
| Láthatóság, EV vagy ismeretlen adózási mód | alapértelmezetten rejtett (opt-in) |
| EV a találati listában | csak város. A teljes címet csak kiválasztáskor adja ki a szerver: 10 percig érvényes, a keresőhöz kötött, aláírt token, és kiadáskor újraellenőrzi a láthatóságot. |
| Cégadatbázis névkeresése | csak `ORGANIZATION` típusú bejegyzés. EV csak pontos adószámra, és akkor is csak várossal. |
| Magánszemély (más fiók partnere) | soha nem jelenik meg más fióknál. Más fiók `client` táblájából nem olvasunk. |
| Minimális lekérdezés | 3 karakter. Szóeleji egyezés, csoportonként legfeljebb 5 találat, nincs lapozás, nincs találatszám. |
| Korlát fiókonként | keresés: 30/perc és 600/nap. Kiválasztás: 20/10 perc és 100/nap. |
| Napló (`partner_search_audit`) | kereső felhasználó azonosítója, művelet (`search`/`resolve`/`rate_limited`), normalizált keresőkifejezés (max. 64 karakter), forrás, a kiválasztott törzsszám, találatszámok, időpont. IP-címet és böngészőazonosítót nem tárolunk. |
| Napló megőrzése | **90 nap** (`AUDIT_RETENTION_DAYS = 90`, `lib/partners/audit.ts`). A törlést a napi cron (`app/api/reminders/run+api.ts`) végzi a teljes futáskor. |
| Kikapcsolás | a következő kérésnél hat. Nincs keresőindex, nincs gyorsítótár, `no-store`. |
| Cégadatbázis (`company_directory`) | a NAV-adatot 30 nap után frissíti, de **törlési határidő nincs**. |

### 2.1 ÚJ ÁSZF 5. pont – Partnerkereső és InvoHub-profilok

**5.1 A partnerkereső működése**

> - Az InvoHub partnermezője számlázáskor a következő forrásokban keres:
>   - a Felhasználó saját partnerei;
>   - más InvoHub-felhasználók céges profiljai, ha azok megjelenhetnek
>     (5.2 pont);
>   - nyilvános cégnyilvántartási adatok;
>   - pontos adószám esetén a NAV adózói nyilvántartása.
> - Más felhasználóktól kizárólag nyilvános nyilvántartási adat jelenik
>   meg: név, adószám és székhely. Egyéni vállalkozónál a találati listában
>   csak a település jelenik meg. A teljes cím csak akkor, ha a Felhasználó
>   a találatot számlakitöltéshez kiválasztja.
> - E-mail-cím, telefonszám, bankszámlaszám és más fiókadat soha nem jelenik
>   meg.
> - Magánszemély partnerek soha nem jelennek meg más felhasználó
>   keresésében.

**5.2 A profil megjelenése**

> - **Gazdasági társaság és más szervezet** (például Kft., Bt., Zrt.)
>   céges profilja alapértelmezetten megjelenhet a partnerkeresőben. A
>   Felhasználó ezt bármikor kikapcsolhatja: Beállítások → Céges profil →
>   Partnerkeresés.
> - **Egyéni vállalkozó** profilja csak akkor jelenik meg, ha ezt a
>   Felhasználó ugyanott kifejezetten bekapcsolja.
> - A kikapcsolás azonnal, a következő kereséstől hatályos.
> - Fiók megszüntetésekor a profil azonnal kikerül a keresésből.
> - A cég a nyilvános cégadatbázisban és a NAV-lekérdezésben a profil
>   kikapcsolása után is megtalálható lehet, mert ezek nyilvános
>   nyilvántartási adatok `[ellenőrizendő, lásd Q6]`.

**5.3 Rendeltetésszerű használat**

> - A partnerkereső kizárólag számla vagy más bizonylat kitöltésére
>   használható.
> - Tilos a profilok listázása, tömeges lekérdezése, gyűjtése, valamint a
>   kapott adatok más célra (például marketingre) történő felhasználása.
> - A Szolgáltató a kereséseket naplózza és korlátozza.
> - Visszaélés esetén a Szolgáltató a hozzáférést korlátozhatja vagy a
>   szerződést felmondhatja `[ellenőrizendő]`.

### 2.2 ÚJ adatkezelési tájékoztató, 4. pont – Partnerkereső és cégadatbázis

**4.1 Cél**

> A számla vevőadatainak gyors és pontos kitöltése, valamint a hibás
> vevőadatok számának csökkentése.

**4.2 Érintettek és adatok**

> - (a) Azok az InvoHub-felhasználók, akiknek a céges profilja megjelenhet.
>   Adataik: név vagy cégnév, adószám, irányítószám, település, cím, ország.
>   Egyéni vállalkozónál a cím csak kiválasztáskor jelenik meg.
> - (b) A NAV adózói nyilvántartásában szereplő adózók, akiknek nyilvános
>   adatait a NAV-tól kérdezzük le, és gyorsítótárazzuk. Adataik: név,
>   adószám, cím, adózói típus.
> - (c) A keresést végző felhasználók. Adataik: felhasználói azonosító, a
>   keresés szövege (legfeljebb 64 karakter), a kiválasztott adózó
>   törzsszáma, találatszámok, időpont.

**4.3 Jogalap** `[NYITOTT KÉRDÉS, lásd Q4–Q5. Ezek javaslatok:]`

> - Gazdasági társaság profilja: az adatkezelő és a felhasználók jogos
>   érdeke (GDPR 6. cikk (1) f)). Az érdekmérlegelési teszt
>   `[KITÖLTENDŐ, külön dokumentum]` kérésre elérhető. Az érintett
>   tiltakozhat, a gyakorlatban a profil kikapcsolásával.
> - Egyéni vállalkozó profilja: hozzájárulás (GDPR 6. cikk (1) a)). A
>   beállítás bekapcsolása a hozzájárulás. Kikapcsolással bármikor
>   visszavonható, ez a korábbi adatkezelés jogszerűségét nem érinti.
> - Nyilvános NAV-adatok (cégadatbázis és NAV-lekérdezés): jogos érdek
>   (GDPR 6. cikk (1) f)) `[ellenőrizendő]`.
> - Keresési napló: jogos érdek (visszaélés-megelőzés, adatbiztonság, GDPR
>   6. cikk (1) f)).

**4.4 Megőrzés**

> - Profil: a beállítás kikapcsolásáig, illetve a fiók megszüntetéséig. A
>   profil a következő kéréstől nem jelenik meg.
> - Keresési napló: 90 nap, utána automatikusan törlődik.
> - Cégadatbázis: `[KITÖLTENDŐ, ma nincs törlési határidő. Lásd Q7.]`

**4.5 Címzettek**

> - A profilt csak bejelentkezett InvoHub-felhasználók látják, a fenti
>   korlátozásokkal.
> - A NAV felé csak a keresett adószám megy ki.

---

## 3. 30 napos értesítő a partnerkereső bevezetéséről

**Ki kapja és mikor:**

- A szövegek PR 3 élesítése előtt legalább 30 nappal mennek ki.
- **A változat:** gazdasági társaságok (`taxMode` = tao/kiva vagy
  `[ellenőrizendő]`), akiknél a profil alapértelmezetten látható lesz.
- **B változat:** egyéni vállalkozók és ismeretlen adózási módú fiókok,
  akiknél semmi nem változik, csak lehetőséget kapnak a bekapcsolásra.
- Előfeltétel: a frissített adatkezelési tájékoztató már a
  www.invohub.hu/adatkezeles oldalon van.
- Helyőrzők: `[DÁTUM]` = hatálybalépés, `[KAPCSOLAT]` = adatvédelmi e-mail-cím.

### 3.1 Alkalmazáson belüli sáv (banner)

**A – cég, hu**

> **Változik a partnerkeresés `[DÁTUM]`-tól.**
> - Céged neve, adószáma és székhelye ettől a naptól megjelenhet más
>   InvoHub-felhasználók partnerkeresésében, amikor számlát állítanak ki
>   neked.
> - E-mail-cím, telefonszám és bankszámlaszám nem jelenik meg.
> - Ha nem szeretnéd, kapcsold ki: Beállítások → Céges profil →
>   Partnerkeresés.
>
> [Beállítás megnyitása] [Részletek az adatkezelési tájékoztatóban]

**A – company, en**

> **Partner search changes on `[DATE]`.**
> - From that day, your company's name, tax number and registered address
>   may appear in other InvoHub users' partner search when they invoice you.
> - Your e-mail, phone number and bank account are never shown.
> - To opt out, go to Settings → Company profile → Partner search.
>
> [Open setting] [Read the privacy notice]

**B – egyéni vállalkozó, hu**

> **Új: megjelenhetsz a partnerkeresésben (`[DÁTUM]`-tól).**
> - Ha bekapcsolod, más InvoHub-felhasználók számlázáskor megtalálhatnak a
>   neveddel és az adószámoddal.
> - A listában csak a településed látszik, a teljes címed csak akkor, ha
>   kiválasztanak.
> - Alapból ki van kapcsolva, nálad semmi nem változik, amíg be nem
>   kapcsolod.
>
> [Beállítás megnyitása]

**B – sole proprietor, en**

> **New: you can appear in partner search (from `[DATE]`).**
> - If you turn it on, other InvoHub users can find you by name and tax
>   number when they invoice you.
> - The list shows only your town. Your full address is shown only when
>   someone picks you.
> - It is off by default, and nothing changes unless you turn it on.
>
> [Open setting]

### 3.2 E-mail

**A – cég, hu**

**Tárgy:** Változik az InvoHub partnerkeresése – `[DÁTUM]`-tól

> Kedves `[Név]`!
>
> `[DÁTUM]`-tól az InvoHub-felhasználók számlázáskor egymás céges profilját
> is megtalálhatják a partnerkeresőben. Így a vevő adatai gyorsabban és
> pontosabban kerülnek a számlára.
>
> **Mi jelenik meg a cégedről?** Csak a nyilvános cégadatok: név, adószám,
> székhely. Ezek ma is szerepelnek a NAV és a cégnyilvántartás nyilvános
> adatai között.
>
> **Mi nem jelenik meg soha?** E-mail-cím, telefonszám, bankszámlaszám,
> partnereid és számláid.
>
> **Hogyan védjük?**
> - Legalább 3 karakteres keresés kell, böngészni vagy listázni nem lehet.
> - A keresések száma korlátozott, és naplózzuk őket.
> - A napló 90 nap után törlődik.
>
> **Ha nem szeretnéd:** kapcsold ki a profilod megjelenését a Beállítások →
> Céges profil → Partnerkeresés menüben. A kikapcsolás azonnal hat, akár
> már most, `[DÁTUM]` előtt is megteheted.
>
> A részleteket a frissített adatkezelési tájékoztatóban találod:
> www.invohub.hu/adatkezeles. Kérdés esetén írj nekünk: `[KAPCSOLAT]`.
>
> Üdvözlettel:
> az InvoHub csapata – DigitalConto Kft.

**A – company, en**

**Subject:** InvoHub partner search is changing on `[DATE]`

> Dear `[Name]`,
>
> From `[DATE]`, InvoHub users can find each other's company profiles in the
> partner search when they create an invoice. This gets the buyer's details
> onto the invoice faster and with fewer mistakes.
>
> **What is shown about your company?** Only the public registry data: name,
> tax number and registered address. These are already public in the NAV
> and company registry records.
>
> **What is never shown?** Your e-mail, phone number, bank account, partners
> and invoices.
>
> **How we protect it:**
> - A search needs at least 3 characters, and profiles cannot be browsed or
>   listed.
> - Searches are rate-limited and logged.
> - The log is deleted after 90 days.
>
> **If you'd rather not appear:** turn it off in Settings → Company profile
> → Partner search. It takes effect immediately, and you can do it now,
> before `[DATE]`.
>
> Details are in the updated privacy notice: www.invohub.hu/adatkezeles.
> Questions: `[CONTACT]`.
>
> Kind regards,
> The InvoHub team – DigitalConto Kft.

**B – egyéni vállalkozó, hu**

**Tárgy:** Új beállítás: megjelenhetsz az InvoHub partnerkeresésében

> Kedves `[Név]`!
>
> `[DÁTUM]`-tól az InvoHub-felhasználók számlázáskor egymás profilját is
> megtalálhatják a partnerkeresőben.
>
> **Egyéni vállalkozóként nálad ez alapból ki van kapcsolva, és ki is marad,
> amíg magad be nem kapcsolod.**
>
> Ha bekapcsolod (Beállítások → Céges profil → Partnerkeresés):
> - a neved és az adószámod kereshető lesz;
> - a listában csak a településed látszik;
> - a teljes címed csak akkor, ha valaki kiválaszt, hogy számlát állítson
>   ki neked.
>
> E-mail-cím, telefonszám és bankszámlaszám soha nem jelenik meg. A
> beállítást bármikor kikapcsolhatod, ez azonnal hat.
>
> Részletek: www.invohub.hu/adatkezeles. Kérdés: `[KAPCSOLAT]`.
>
> Üdvözlettel:
> az InvoHub csapata – DigitalConto Kft.

**B – sole proprietor, en**

**Subject:** New setting: you can appear in InvoHub partner search

> Dear `[Name]`,
>
> From `[DATE]`, InvoHub users can find each other's profiles in the partner
> search when they create an invoice.
>
> **As a sole proprietor, this is off for you by default, and it stays off
> unless you turn it on.**
>
> If you turn it on (Settings → Company profile → Partner search):
> - your name and tax number become searchable;
> - the list shows only your town;
> - your full address is shown only when someone picks you to invoice you.
>
> Your e-mail, phone number and bank account are never shown. You can turn
> it off at any time, with immediate effect.
>
> Details: www.invohub.hu/adatkezeles. Questions: `[CONTACT]`.
>
> Kind regards,
> The InvoHub team – DigitalConto Kft.

---

## 4. Adatkezelési tájékoztató – Stripe és AI-asszisztens

### 4.1 ÚJ 3.1 pont – Adatfeldolgozók és címzettek (váz)

A kódból ismert szolgáltatók. A szerződő entitásokat, a székhelyeket és a
garanciákat a tényleges szerződések alapján kell kitölteni.

| Szolgáltató | Szerep | Adatok | Harmadik ország |
|---|---|---|---|
| Vercel Inc. | tárhely, futtatás | minden alkalmazásadat átmenetileg, naplók | USA `[ellenőrizendő: DPF/SCC]` |
| Neon | adatbázis | minden tárolt adat | `[ellenőrizendő: régió]` |
| E-mail-küldő (SMTP, alapértelmezés: `smtp.gmail.com`) | e-mail kézbesítés | címzett, tárgy, tartalom, csatolt PDF | `[ellenőrizendő]` |
| Stripe | előfizetési díj beszedése | lásd 5. pont | `[ellenőrizendő]` |
| OpenAI | AI-asszisztens | lásd 6. pont | USA `[ellenőrizendő]` |
| NAV | hatóság, nem adatfeldolgozó | számlaadat-szolgáltatás, adószám-lekérdezés | – |

### 4.2 ÚJ 5. pont – Előfizetés és fizetés (Stripe)

**5.1 A Stripe szerepe**

> - A fizetős előfizetések díját a Stripe (Stripe Payments Europe Ltd.,
>   Írország `[ellenőrizendő]`) szedi be.
> - A Stripe a díjbeszedéshez a DigitalConto Kft. adatfeldolgozójaként jár
>   el.
> - Csalásmegelőzési és pénzügyi szabályozási kötelezettségei teljesítéséhez
>   a Stripe önálló adatkezelő. Az erre vonatkozó tájékoztatója:
>   https://stripe.com/privacy `[ellenőrizendő: a szerepmegosztás a Stripe
>   DPA-ja szerint]`.

**5.2 Az InvoHub által a Stripe-nak átadott adatok**

> - A fiók bejelentkezési e-mail-címe és neve.
> - Belső felhasználói azonosító.
> - A választott csomag és a fizetési időszak.

`[Ha a Checkout számlázási címet és adószámot is bekér (7. pont), ez a lista
bővül: cégnév, cím, adószám / közösségi adószám.]`

**5.3 A Felhasználó által közvetlenül a Stripe-nak megadott adatok**

> - Bankkártyaadatok és a fizetéshez szükséges adatok.
> - Ezeket az InvoHub nem kapja meg. Legfeljebb a Stripe által visszaadott
>   azonosítókat és állapotokat kapja.

**5.4 Az InvoHubban tárolt fizetési adatok**

> - Stripe ügyfél- és előfizetés-azonosító.
> - Csomag, fizetési időszak, előfizetési állapot.
> - Az időszak vége, lemondási jelzés.
> - A sikertelen fizetés kezdete.
> - A feldolgozott Stripe-események azonosítója (az ismételt feldolgozás
>   kizárására).
> - Kártyaszámot nem tárolunk.

**5.5 Jogalap**

> - Az előfizetési szerződés teljesítése (GDPR 6. cikk (1) b)).
> - A díjról kiállított számla és a számviteli bizonylatok megőrzése: jogi
>   kötelezettség (GDPR 6. cikk (1) c); Áfa tv., Számv. tv. 169. §).

**5.6 Megőrzés**

> - Előfizetési adatok: a szerződés megszűnéséig, utána
>   `[KITÖLTENDŐ]`-ig.
> - A díjról kiállított számla és a kapcsolódó adatok: 8 év.

**5.7 Értesítések**

> A sikertelen fizetésről és a kártya lejáratáról a Stripe közvetlenül
> küldhet e-mailt a Felhasználónak.

### 4.3 ÚJ 6. pont – AI-asszisztens

**Kódállapot** (`lib/assistant/*`):

- **Hozzáférés:** csak bekapcsolt flag mellett, engedélyezett fiókoknak
  (`ASSISTANT_ALLOWED_ACCOUNTS`).
- **Modell:** OpenAI Chat Completions API, alapértelmezés `gpt-4.1-mini`.
  Minden hívás `store: false` jelzéssel megy.
- **Mi megy az OpenAI-hoz:**
  - rendszerprompt;
  - a felhasználó üzenete;
  - ugyanannak a beszélgetésnek legfeljebb 30 korábbi üzenete, szövegként;
  - a meghívott eszközök eredménye a felhasználó saját adataiból: számlák,
    partnerek (magánszemélyek nevével és címével együtt), termékek,
    kintlévőségek, beállítások értékei, nyilvános cégadatok;
  - a DigitalConto GYIK releváns bejegyzései.
- **Kiszűrés:** a jelszó-, API-kulcs- és NAV-kulcs-mintákat a szerver
  kiszűri (`[redacted]`), mielőtt bármit tárol vagy elküld.
- **Logó:** a modell csak az azonosítóját, a típusát és a méretét kapja
  meg, a képet nem.
- **Bankszámlaszám:** ha a felhasználó beírja a chatbe, az a modellhez is
  eljut.
- **Diktálás (2026-12-07, webes felület):** a mikrofongombbal felvett hang
  az OpenAI `/v1/audio/transcriptions` végpontjára megy (alapértelmezés
  `gpt-4o-mini-transcribe`), legfeljebb 60 másodperc. Sem a hangot, sem az
  átírt szöveget nem tároljuk és nem naplózzuk; a naplóban csak a felvétel
  mérete és hossza szerepel. A szöveg a beviteli mezőbe kerül, és csak akkor
  megy tovább a chatbe, ha a Felhasználó elküldi. Az átírási végpontnak
  nincs `store` kapcsolója.
- **Tárolás az InvoHubban:**
  - a beszélgetések a felhasználó törléséig megmaradnak, automatikus
    lejárat nincs (tulajdonosi döntés, 2026-12-05);
  - a törlés végleges;
  - a műveleti napló (`assistant_action`) 90 napos megőrzésre készült;
  - a napi tokenszámláló a chat törlése után is megmarad, de csak számokat
    tartalmaz.
- **Nincs automatizált döntés:** minden módosító művelet (kiállítás,
  küldés, sztornó, beállítás) csak a felhasználó gombnyomására fut le.

**Javasolt szöveg:**

**6.1 Mire szolgál**

> - Az AI-asszisztens a Felhasználó kérésére adatokat olvas a fiókjából, és
>   számlatervezetet vagy beállítás-módosítást készít elő.
> - Általános kérdésekre kizárólag a DigitalConto Kft. GYIK-tudásbázisa
>   alapján válaszol.
> - Az asszisztens önállóan nem állít ki, nem küld el és nem módosít semmit.
>   Minden ilyen művelethez a Felhasználónak egy megerősítő gombot kell
>   megnyomnia.
> - A válaszok tájékoztató jellegűek, és nem minősülnek adó- vagy jogi
>   tanácsnak.
> - A Felhasználó a felületen látja, hogy mesterséges intelligenciával
>   kommunikál `[ellenőrizendő: AI Act 50. cikk]`.

**6.2 Kezelt adatok**

> - A Felhasználó üzenetei és az asszisztens válaszai.
> - A beszélgetéshez szükséges adatok a Felhasználó fiókjából: számlák,
>   partnerek (köztük magánszemély vevők neve és címe), termékek,
>   beállítások.
> - Nyilvános cégadatok.
> - Az elvégzett műveletek naplója.
> - Jelszót, API-kulcsot és NAV-hozzáférési kulcsot az asszisztens nem kér.
>   Ha mégis beírják, a rendszer a továbbítás és a tárolás előtt kiszűri.

**6.3 Adattovábbítás az OpenAI részére**

> - A válasz előállításához az üzenetet és a szükséges fiókadatokat az
>   OpenAI `[KITÖLTENDŐ: szerződő entitás]` adatfeldolgozónak továbbítjuk.
> - Az OpenAI-t arra utasítjuk, hogy a beszélgetést ne tárolja (`store:
>   false`). Az OpenAI a saját feltételei szerint visszaélés-figyelés
>   céljából korlátozott ideig megőrizheti a kéréseket
>   `[ellenőrizendő: időtartam a DPA szerint]`.
> - Az adatokat az OpenAI nem használja modelltanításra
>   `[ellenőrizendő: API-feltételek]`.
> - Az adattovábbítás harmadik országba (USA) is irányulhat. Garancia:
>   `[KITÖLTENDŐ: EU–USA adatvédelmi keret / általános szerződési
>   feltételek]`.
> - Ha a Felhasználó diktál, a hangfelvételt átírásra az OpenAI-nak
>   továbbítjuk; a hangot és az átírt szöveget az InvoHub nem tárolja
>   `[ellenőrizendő: az OpenAI megőrzési ideje hangfelvételnél a DPA
>   szerint]`.

**6.4 Jogalap**

> - A Felhasználó adatai: a szerződés teljesítése (GDPR 6. cikk (1) b)), az
>   asszisztens a Felhasználó kérésére fut.
> - A Felhasználó partnereinek adatai: ezeket a Szolgáltató a Felhasználó
>   megbízásából, adatfeldolgozóként kezeli `[NYITOTT KÉRDÉS, lásd Q9]`.
> - Műveleti napló: jogos érdek (biztonság, visszaélés-megelőzés).

**6.5 Megőrzés**

> - A beszélgetések addig maradnak meg, amíg a Felhasználó törli őket. A
>   törlés végleges.
> - A műveleti napló 90 nap után törlődik `[ellenőrizendő: ma nincs
>   ütemezve, lásd 7. pont]`.
> - A felhasználási számláló (tokenek száma naponta) üzenettartalmat nem
>   tárol.

---

## 5. Később (rövid helyőrzők – még NEM közzéteendők)

**ÁSZF 7. / adatkezelés 8. – Élő bankkapcsolat (később)**

> `[később]`
> - A bankszámla-adatok élő lekérdezése egy MNB-engedéllyel rendelkező
>   számlainformációs szolgáltatón (AISP) keresztül történik
>   (`[KITÖLTENDŐ: szolgáltató, pl. Salt Edge / Enable Banking]`).
> - A Felhasználó a hozzájárulást a saját bankjánál adja meg, és ott is
>   vonhatja vissza.
> - Az InvoHub a tranzakciókat csak a kifizetett és kifizetetlen számlák
>   párosítására használja.
> - Bizonytalan párosítást soha nem véglegesít automatikusan.
> - Ma csak fájlimport (CSV / camt.053) van, élő kapcsolat nincs.

**ÁSZF 7. / adatkezelés 8. – Fizetési oldal a számlákhoz (később)**

> `[később]`
> - A Felhasználó a számláihoz nyilvános fizetési oldalt kapcsolhat be, a
>   saját fizetési fiókjával (Stripe, később Revolut, Wise).
> - A vevő által fizetett összeg közvetlenül a Felhasználó saját fizetési
>   szolgáltatói fiókjába érkezik.
> - Az InvoHub nem pénzforgalmi szolgáltató, a pénzt nem kezeli és nem
>   tartja.
> - A fizetésre a vevő és a választott fizetési szolgáltató közötti
>   feltételek vonatkoznak.

---

## 6. Nyitott jogi kérdések az ügyvédnek

**Q1. Fogyasztó vagy vállalkozás**

- Csak vállalkozások (adóalanyok) regisztrálhatnak? Ma a regisztráció nem
  kér adószámot `[ellenőrizendő]`.
- Ha magánszemély is regisztrálhat, kell-e 14 napos elállási jog a
  45/2014. Korm. rendelet szerint, és lemondhat-e róla a fogyasztó azonnal
  induló digitális szolgáltatásnál?
- Elég-e kizárni a fogyasztókat az ÁSZF-ben?

**Q2. Egyoldalú díj- és ÁSZF-módosítás B2B-ben**

- Elég-e a 30 napos értesítés és a lemondási lehetőség?
- Hogyan válik az ÁSZF és az árlap-melléklet a szerződés részévé
  (Ptk. 6:78. §)?

**Q3. Időarányos visszatérítés**

- Elfogadható-e, hogy lemondáskor nincs időarányos visszatérítés?
- Elfogadható-e a Stripe-arányosítás a csomagváltáskor?
- Mi legyen a díjjal szolgáltatáshiba vagy leállás esetén?

**Q4. Partnerkereső, cégek: jogos érdek**

- Elfogadható-e a jogos érdek a cégek alapértelmezett megjelenítésére
  (opt-out)?
- Személyes adat-e egy cégnév, amely természetes személy nevét
  tartalmazza?
- Elég-e a 30 napos értesítés és a kikapcsolás lehetősége, vagy
  hozzájárulás kell?
- Kell érdekmérlegelési teszt. Ki írja meg?

**Q5. Partnerkereső, egyéni vállalkozók: hozzájárulás**

- Érvényes GDPR-hozzájárulás-e egy beállítás-kapcsoló, és milyen kísérő
  szöveg kell mellé?
- Arányos-e, hogy a teljes cím kiválasztáskor kiadható? A korlát 20
  kiválasztás 10 percenként és 100 naponta, naplózva.

**Q6. A kikapcsolás valódi hatása**

- A céges profil kikapcsolása csak az „InvoHub-felhasználók” csoportot
  rejti el.
- Ugyanaz a cég a NAV-ból gyorsítótárazott cégadatbázisban (csak
  szervezetek, név szerint) és pontos adószámra a NAV-lekérdezésben továbbra
  is megjelenik.
- Elég-e ezt átláthatóan leírni? Kell-e tiltakozási lehetőség a
  cégadatbázisra is?

**Q7. Cégadatbázis (már élő!)**

- A `company_directory` NAV-adatokat tárol, egyéni vállalkozók nevét és
  címét is, törlési határidő nélkül.
- Ezt a mostani tájékoztató nem írja le. Mi a jogalap, és mi legyen a
  megőrzési idő?
- A NAV-lekérdezés a platform saját technikai felhasználójával fut. Ez
  megengedett?

**Q8. Keresési napló**

- Elfogadható-e a 90 napos megőrzés?
- Szükséges és arányos-e a keresőkifejezés tárolása (max. 64 karakter)?

**Q9. Adatkezelői és adatfeldolgozói szerepek**

- A Felhasználó partnereinek (vevőinek) adatai tekintetében a DigitalConto
  Kft. adatfeldolgozó-e?
- Ha igen, kell egy GDPR 28. cikk szerinti adatfeldolgozói szerződés
  (ÁSZF-melléklet), és kell az al-adatfeldolgozók listája (Vercel, Neon,
  e-mail, OpenAI, Stripe) a változásértesítéssel együtt.

**Q10. OpenAI**

- Megvan-e a DPA, és melyik entitással?
- Milyen garancia van a harmadik országba (USA) történő továbbításra?
- Mennyi ideig őrzi meg az OpenAI a kéréseket visszaélés-figyelés miatt?
- Kell-e fiókszintű hozzájárulás vagy opt-in az asszisztenshez, mert az
  harmadik személyek (vevők) adatait is továbbítja?
- Az AI Act 50. cikk szerinti átláthatósági kötelezettség vonatkozik-e
  ránk, és mikortól?

**Q11. Asszisztens-beszélgetések megőrzése**

- Elfogadható-e, hogy a beszélgetések határidő nélkül megmaradnak, amíg a
  felhasználó nem törli őket? A korábbi terv 30 napot írt.
- Mi legyen a műveleti napló megőrzési ideje?

**Q12. DigitalConto kettős szerepe**

- A DigitalConto könyvelőiroda és egyben az InvoHub üzemeltetője. Az
  asszisztens a könyvelőiroda GYIK-jéből válaszol adókérdésekre.
- Elég-e a felelősségkorlátozás és a „nem adótanácsadás” figyelmeztetés?
- Felmerül-e összeférhetetlenség vagy reklámjogi kérdés?

**Q13. Számla a díjról**

- Kell-e külön elfogadó nyilatkozat az elektronikus számlához
  (Áfa tv. 175. §)?
- Mi legyen az EU-s adóalany vevőkkel: fordított adózás, VIES?
- Biztosan a DigitalConto Kft. állítja ki a számlát, és ő az ÁSZF szerinti
  szolgáltató is?
- Elég-e kimondani, hogy a Stripe-nyugta nem számla?

**Q14. Sikertelen fizetés**

- Elfogadható-e a 7 napos türelmi idő, utána visszaesés az Ingyenes
  csomagra?
- Kell-e külön felszólítás a visszaesés előtt?

**Q15. Béta-felhasználók**

- Elég-e a „2027. június 30-ig díjmentes” ígéret és a 30 napos értesítés?
- Van-e jogi kockázat abban, hogy a béta alatt regisztrálók korlátlan
  használatot kaptak?

**Q16. Később: élő bankkapcsolat**

- Kell-e bármilyen MNB-bejelentés az InvoHub részéről, ha egy AISP
  engedélye alatt működünk?
- Ügynökként vagy partnerként működünk?

**Q17. Később: fizetési oldal**

- Valóban nem minősül-e pénzforgalmi szolgáltatásnak (Pft., 2009. évi
  LXXXV. tv.), ha a pénz Stripe Connecten át közvetlenül a felhasználó
  fiókjába megy?
- Kell-e ehhez külön ÁSZF-pont a vevők felé?

**Q18. Hiányzó alapadatok**

- A DigitalConto Kft. cégadatai, a panaszkezelés elérhetősége és az
  impresszum.
- Kötelező-e DPO-t kijelölni?

---

## 7. Kódeltérések a tulajdonosnak (nem jogi kérdés, de a szövegnek igaznak kell lennie)

1. **Béta-időszak.** A `BILLING_GRANDFATHER_UNTIL`
   (`lib/billing/entitlements.ts`) **regisztrációs határdátum**: az előtte
   létrehozott fiókok **határidő nélkül** korlátlanok maradnak. A
   tulajdonosi döntés („díjmentes 2027-06-30-ig”) végdátumot jelent. Ehhez a
   logika módosítása kell, különben a 4.9 pont nem igaz.
2. **Stripe Checkout.** Nem számít fel 27% áfát, és nem kér számlázási
   címet vagy adószámot. Ezek nélkül a díjszámla (4.10) nem állítható ki.
3. **Türelmi idő és Stripe-újrapróbálkozás.** A kód 7 nap türelmi időt ad
   (`PAYMENT_GRACE_DAYS`). A Stripe beépített újrapróbálkozási és
   felszólító ütemezését ehhez kell igazítani.
4. **Az asszisztens műveleti naplója** (`assistant_action`):
   - a kódkomment szerint „csak metaadat”, de a tábla az eszközök
     (secret-szűrt) bemenetét és eredményét is tárolja (`input`, `result`
     jsonb), ami partner- és számlaadat lehet;
   - a `purgeOldAuditLog` nincs ütemezve, tehát a 90 nap ma nem teljesül.
5. **Fiók megszüntetése.** A `lib/account/closure.ts` a `company` sort
   **megtartja** (a számlák 8 éves megőrzése miatt). A partnerkereső-terv
   szerint viszont a fióktörlés kaszkádolja a `company` sort. PR 3-nak ezért
   a megszüntetett fiókokat (`user.closedAt`) kifejezetten ki kell zárnia,
   különben az 5.2 pont („fiók megszüntetésekor azonnal kikerül”) nem igaz.
6. **A partnerkereső audit-napló törlése** csak a teljes cron-futásban fut
   (`/api/reminders/run` GET). Ha a cron nem fut, a 90 nap nem teljesül.
7. **A cégadatbázis** (`company_directory`) sorai nem törlődnek, a 30 napos
   TTL csak frissítési határidő.
