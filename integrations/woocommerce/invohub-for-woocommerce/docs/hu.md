# InvoHub for WooCommerce - dokumentáció (magyar)

English version: [en.md](en.md)

> **Állapot: még nem indult el.** Az InvoHub webshop-kapcsolata az indítási kapu mögött van. Ez az útmutató azt írja le, amit a bővítmény ma tud, hogy pilot jelleggel be tudd állítani; nem ígéret az elérhetőségre. A bővítmény nem számol áfát és nem ad számlaszámot - ezt az InvoHub végzi. Semmi itt nem adó- vagy jogi tanács.

Tartalom: [Követelmények](#követelmények) · [Telepítés](#telepítés) · [Webshop összekötése](#webshop-összekötése) · [Beállítások](#beállítások) · [Pénztár működése](#pénztár-működése) · [Csak vázlat, és az ellenőrző lista](#csak-vázlat-és-az-ellenőrző-lista) · [Visszatérítés és „Sztornó szükséges”](#visszatérítés-és-sztornó-szükséges) · [Teszt mód](#teszt-mód) · [Az InvoHubnak küldött adatok](#az-invohubnak-küldött-adatok) · [Hibaelhárítás](#hibaelhárítás) · [Eltávolítás](#eltávolítás)

## Követelmények

- WordPress 6.5 vagy újabb, PHP 7.4 vagy újabb.
- WooCommerce 8.9 vagy újabb, aktiválva. Ez tartalmazza az Action Schedulert, amit a bővítmény a háttérben küldéshez használ; a beállítások oldalon látszik, elérhető-e.
- A bővítmény jelzi a kompatibilitást a High-Performance Order Storage (HPOS) tárolással és a blokk-alapú kosár/pénztár oldallal.
- InvoHub fiók, amelyben **tulajdonos vagy adminisztrátor** vagy (webshop-kapcsolatot csak ők hozhatnak létre és kezelhetnek), kitöltött cégprofillal. Hiányos cégprofil esetén a rendelések vázlatok maradnak.
- A szervered tudjon kimenő HTTPS-kérést indítani a `https://app.invohub.hu` felé.

## Telepítés

1. Telepítsd és aktiváld a WooCommerce-et.
2. Másold az `invohub-for-woocommerce` bővítménymappát a `wp-content/plugins/` könyvtárba (például SFTP-vel), majd a Bővítmények oldalon aktiváld az **InvoHub for WooCommerce** bővítményt. Letölthető csomag még nincs.
3. Aktiváláskor a bővítmény létrehozza a naplótáblát és egy napi takarító feladatot, és felveszi az alapértelmezett beállításokat. Új telepítésen a **teszt mód be van kapcsolva**.
4. Új almenü jelenik meg: **WooCommerce → InvoHub számlázás**. Megnyitásához `manage_woocommerce` jogosultság kell (bolt-menedzser vagy adminisztrátor).

Ha a WooCommerce nincs aktív, a bővítmény csak egy hibaüzenetet mutat az admin felületen, és semmi mást nem csinál.

## Webshop összekötése

1. Az InvoHubban nyisd meg a **Beállítások → Webshop kapcsolatok** oldalt. Kapcsolatot csak a munkaterület tulajdonosa és az adminisztrátorok hozhatnak létre; a többi szerepkör csak olvashatja a listát.
2. A WooCommerce kártyán nyomd meg az **Összekötés** gombot. Add meg a bolt nevét és `https://` webcímét, majd nyomd meg a **Kulcs létrehozása** gombot.
3. Az InvoHub a kulcsot **csak egyszer** mutatja: egy nyilvános (`ih_pk_...`) és egy titkos (`ih_sk_...`) kulcsot. A titkos kulcs később nem kérhető le; ha elveszted, cserélni kell (**Kulcs cseréje**), amivel a régi azonnal érvénytelen lesz. A kulcs csak rendelést tud beküldeni ehhez a kapcsolathoz (és a pénztári adószám-ellenőrzést futtatni); számlákat nem listázhat és nem tölthet le, a beállításaidat nem olvashatja.
4. WordPressben nyisd meg a **WooCommerce → InvoHub számlázás** oldalt, és illeszd be a kulcsot az **API-kulcs** mezőbe. **Fontos:** a bővítmény a két részt egyetlen mezőben, kettősponttal összefűzve várja, elöl a nyilvános kulccsal:

   ```
   ih_pk_xxx:ih_sk_xxx
   ```

   Az InvoHub a két értéket külön mutatja, ezért a kettőspontot te írd be. Ha az érték nem ilyen alakú, a bővítmény elutasítja („That does not look like an InvoHub API key. The previous key was kept.”).
5. Mentsd el, majd nyomd meg a **Kapcsolat tesztelése** gombot. „A kapcsolat működik.” esetén a kulcs érvényes, és az InvoHubban a kapcsolat „Várakozik az első kapcsolatra” állapotból **Aktív**ra vált. Az „Invalid API key or disabled connection.” hibás kulcsot vagy bontott kapcsolatot jelent; a „Could not reach InvoHub. Try again later.” hálózati hiba.

Alternatíva: a kulcsot az adatbázis helyett a `wp-config.php`-ban is megadhatod:

```php
define( 'INVOHUB_API_KEY', 'ih_pk_xxx:ih_sk_xxx' );
```

Ilyenkor a beállítási mező csak olvasható. A mentett kulcsból mindig csak az utolsó négy karakter látszik.

## Beállítások

Minden beállítás a **WooCommerce → InvoHub számlázás → Beállítások** fülön van.

| Beállítás | Értékek | Alapérték | Mit csinál |
|---|---|---|---|
| API-kulcs | `ih_pk_...:ih_sk_...` | üres | Minden kérést ezzel hitelesít. Mentéskor üresen hagyva a tárolt kulcs megmarad. Felülírja a `wp-config.php`-beli `INVOHUB_API_KEY`. |
| InvoHub címe | csak olvasható | `https://app.invohub.hu` | Nem beállítás. Teszt/staging környezethez a `wp-config.php`-ban add meg az `INVOHUB_API_BASE` állandót (csak https; sima http csak `localhost` és `.test` gépnévre). Minden más az alapértelmezésre esik vissza. |
| Számla készüljön, amikor a rendelés | Feldolgozás alatt / Teljesítve | Teljesítve | Melyik rendelésállapot indítja a küldést. |
| Küldés | Automatikus / Kézi (gomb a rendelésen) | Automatikus | Kézi módban semmi nem megy ki, amíg meg nem nyomod a rendelés oldalán a gombot. |
| Teszt mód | be / ki | **be** | Szárazfutás: az InvoHub csak ellenőrzi a rendelést. Lásd: [Teszt mód](#teszt-mód). |
| Számlalinkek vevőknek | be / ki | be | PDF-letöltő link a vevői e-mailekben és oszlop a Fiókom → Rendelések alatt. |
| Cégmezők a pénztárban | be / ki | be | Cég jelölőnégyzet, adószám és cégnév mező a pénztárban. |

Az oldal csak olvasható állapotsorokat is mutat: elérhető-e az Action Scheduler, hány háttérfeladat függőben van vagy hibás, és be van-e kapcsolva a HPOS.

Rendelés oldal: minden rendelésen van egy **InvoHub invoice** doboz az állapottal (Nem küldtük el, Sorban, Elküldve, Számla kiállítva, Vázlat, ellenőrzésre vár, Elvetve, Sikertelen, Nem küldtük el: lemondott vagy teljesen visszatérített) és a számlaszámmal, ha van. A gomb először **Számla készítése**, később **Számla újraküldése**. Az elvetett rendelés újraküldésekor vázlatként nyílik újra, soha nem állítódik ki automatikusan.

## Pénztár működése

A **Cégmezők a pénztárban** bekapcsolt állapotában a klasszikus pénztár kap egy „Cégként vásárolok” jelölőnégyzetet. Bepipálva megjelenik az **Adószám** és a **Cégnév** mező.

- A számot először helyben ellenőrzi (formátum `12345678-1-23` és ellenőrző számjegy). Hibás magyar adószámmal a rendelés nem adható le („The tax number is not valid. Check the digits (format 12345678-1-23).”).
- A helyben érvényes magyar adószámot rövid várakozás (kb. 0,6 mp) után a bolt szerverén keresztül - soha nem közvetlenül a böngészőből - az InvoHubon át keresi az adóhatósági nyilvántartásban.
- **Csak cégeknél:** ha a nyilvántartás szerint az adózó szervezet (cég), a **cégnév, irányítószám, város és utca/házszám** kitöltődik a vevőnek, aki még módosíthatja. **Egyéni vállalkozónál** és minden más adózótípusnál az InvoHub csak azt erősíti meg, hogy a szám érvényes; semmi nem töltődik ki, a vevő maga írja be az adatokat („Tax number is valid. Please fill in the company details.”).
- Ha a nyilvántartás nem találja a számot, vagy nem elérhető, a vevő jelzést kap, és **így is leadhatja a rendelést**. A rendelés ilyenkor vázlatként érkezik az InvoHubba ellenőrzésre.
- Külföldi adószámot (`HU`-tól eltérő betűpárral kezdődik) nem keres: „Foreign company: please fill in the details.” A csupasz `HU` + nyolc számjegy a teljes adószám megadására kéri a vevőt.
- A lekérdezések korlátozottak: látogatónként 10 / 10 perc, boltra összesen 20 / perc. A korlát felett a vevő a „nyilvántartás nem elérhető” jelzést látja.
- **Blokk-alapú pénztár:** a cég jelölőnégyzet és az adószám kiegészítő pénztármezőként regisztrálódik, de itt **nincs élő lekérdezés és nincs automatikus kitöltés**; a számot csak formátumra ellenőrzi a rendelés leadásakor. Ezt a részt valódi WooCommerce tesztkörnyezetben még nem igazoltuk, ezért élesítés előtt próbáld ki a saját boltodon.

A cégnév számlázási cégnévként, az adószám a rendelésen mentődik (az uniós adószám, pl. `HU12345678`, vagy külföldi szám uniós adószámként).

## Csak vázlat, és az ellenőrző lista

Induláskor **minden webshop-rendelés vázlatként érkezik** az InvoHubba; az automatikus kiállítás szerveroldalon ki van kapcsolva. A bővítményben ezért a rendelés rendszerint a **Vázlat, ellenőrzésre vár** állapotba kerül, „InvoHub: draft created, waiting for review” rendelésjegyzettel.

1. Az InvoHubban nyisd meg a **Számlák → Webshopból érkezett, ellenőrizendő** oldalt (menüben: **Webshop rendelések**).
2. Minden vázlaton látszik, miért kell ránézni (például *Jóváhagyás szükséges*, *Hiányzó cím*, *Ismeretlen ÁFA*, *Adószám nem ellenőrizhető*, *EU magánszemély · OSS*). A blokkoló okokat előbb ki kell javítani a **Szerkesztés** gombbal.
3. A **Kiállítás** gombbal kiállítod a számlát (sorszámot kap, és a szokásos módon véglegesedik), az **Elvetés** gombbal törlöd a vázlatot. Az elvetés a WooCommerce-beli rendelést nem érinti.

A bővítmény nagyjából óránként megnézi a 30 napnál fiatalabb vázlatokat (futásonként legfeljebb 20-at), és frissíti a rendelést, ha az InvoHubban kiállítottad vagy elvetetted: a rendelésjegyzet „InvoHub: invoice issued - <számlaszám>” vagy „InvoHub: the draft was discarded” lesz.

Vevők: kiállított számlánál az e-mailben és a Fiókom alatt lévő PDF-link működik a rendelés tulajdonosának vagy annak, aki ismeri a rendelés kulcsát. Amíg a rendelés sorban van vagy el van küldve, a Fiókom oldalon „The shop will issue it soon” látszik. Vázlatnál nincs link.

## Visszatérítés és „Sztornó szükséges”

A bővítmény a visszatérítést és a lemondást **jelenti** az InvoHubnak; sztornót (stornó számlát) vagy helyesbítőt soha nem készít. Olyan rendelést nem jelent, amelyről az InvoHub nem tud.

- A visszatérítés vagy lemondás a háttérben sorba kerül, és az összeggel, a pénznemmel és az indoklással megy ki. Az a lemondott vagy teljesen visszatérített rendelés, amelyet az InvoHub sosem kapott meg, soha nem lesz számla (állapot: „Nem küldtük el: lemondott vagy teljesen visszatérített”).
- Ha a számla már **ki van állítva**, az InvoHub alkalmazáson belüli értesítést készít, és a rendelés megjelenik a webshop-ellenőrző oldal **Sztornó szükséges** blokkjában („a rendelést a boltban visszatérítették, a számlát nem sztornóztuk automatikusan”). A számlát megnyitod, és a sztornót te végzed el az InvoHubban. A WooCommerce-ben a rendelésjegyzet: „InvoHub: refund reported - the storno must be done in InvoHub.”
- Ha a rendelés még **vázlat**, nem blokkoló „visszatérített rendelés” jelzést kap, hogy elvethesd.
- Ha a visszatérítés előbb ér az InvoHubhoz, mint maga a rendelés, az InvoHub megőrzi az értesítést, és a vázlat létrehozásakor alkalmazza.
- Ugyanazon visszatérítés kétszeri küldése ártalmatlan. Átmeneti hibánál újrapróbálkozik (lásd: Hibaelhárítás).

## Teszt mód

Teszt mód új telepítésen **alapból be van kapcsolva**; a beállítások oldalon sárga figyelmeztetés jelzi. Teszt módban az InvoHub **szárazfutást** végez: ellenőrzi a rendelést és megmondja, mi történne, de **nem hoz létre vázlatot vagy számlát, nem használ számlaszámot**, és semmit nem küld a NAV-nak. A rendelésjegyzet: „InvoHub: test mode - dry run only, no invoice was created”, a rendelés állapota „Elküldve”. A visszatérítési jelentéseket nyugtázza, de nem tárolja. Az InvoHub kapcsolatkártyáján „Teszt módban” állapot látszik.

Tartsd bekapcsolva a teszt módot, amíg a próbarendelések rendben nem néznek ki, utána kapcsold ki. A csak szárazfutott rendelésekből később nem lesz automatikusan számla; kikapcsolt teszt móddal használd a rendelésen a **Számla újraküldése** gombot a vázlat létrehozásához.

## Az InvoHubnak küldött adatok

Ez megegyezik a bővítmény `readme.txt` fájljának „External services” szakaszával. A bővítmény az InvoHub szolgáltatáshoz kapcsolódik (alapértelmezett cím: `https://app.invohub.hu`) a számlák létrehozásához.

- **Amikor a rendelés eléri a választott állapotot**, vagy megnyomod a rendelésen a gombot: rendelésazonosító, sorszám, állapot, dátumok (létrehozás, fizetés, teljesítés), pénznem, végösszeg és összes áfa, az árak bruttó/nettó jellege, a vevő megjegyzése, a tételek (név, cikkszám, mennyiség, összegek, adókulcs), kuponkódok és összegek, fizetési mód, annak neve és tranzakcióazonosítója, a vevő vezeték- és keresztneve, cégneve, adószáma és uniós adószáma, e-mail-címe, számlázási és szállítási címe, a bolt webcíme, a bővítmény verziója és a teszt mód jelzője.
- **A pénztárban**, amikor a vevő magyar adószámot ír be: az adószám, a cég adóhatósági nyilvántartásban való kereséséhez.
- **Visszatérítéskor vagy lemondáskor:** a visszatérítés azonosítója, összege, pénzneme és indoklása.
- **A „Kapcsolat tesztelése”** csak a bővítmény verzióját és a teszt mód jelzőjét küldi.
- A kéréseket az API-kulcsod hitelesíti, amely csak az `Authorization` fejlécben megy ki. A kulcs a WordPress options táblában tárolódik (nem automatikusan betöltve), és soha nem látszik teljesen. A vevői számla-PDF a boltodon át streamelődik, lemezre nem íródik.

Szolgáltató: InvoHub. Általános szerződési feltételek: `TODO(owner)`: ÁSZF webcíme. Adatkezelési tájékoztató: `TODO(owner)`: adatkezelési tájékoztató webcíme.

## Hibaelhárítás

**Napló fül.** A **WooCommerce → InvoHub számlázás → Napló** az utolsó 100 eseményt mutatja (a 30 napnál régebbieket naponta törli). Oszlopok: idő (UTC), rendelés, esemény (`send`, `refund`, `poll`, `ping`), eredmény (`ok`, `retry`, `failed`, `skipped`), HTTP-állapot, kód, próbálkozás. Adószámot sosem naplóz.

**Újrapróbálkozás.** A sikertelen küldést a bővítmény magától megismétli 5 perc, 30 perc, 2 óra, 12 óra és 24 óra múlva (hosszabb, ha az InvoHub `Retry-After` értéket küld). Legfeljebb öt újrapróbálkozás történik; ha a hatodik próba is hibás, a rendelés **Sikertelen** állapotba kerül rendelésjegyzettel; a **Számla újraküldése** gombbal friss próbálkozási kerettel indíthatod újra. Ugyanazon rendelés ismételt küldése soha nem hoz létre második számlát.

| Tünet vagy kód | Jelentés | Teendő |
|---|---|---|
| Piros üzenet: „InvoHub: invalid API key or disabled connection. Orders are not being sent.” (HTTP 401 vagy 403) | Hibás, cserélt vagy visszavont kulcs, vagy az InvoHubban bontották a kapcsolatot. Nem próbálkozik újra. | Hozz létre vagy cserélj kulcsot az InvoHubban, illeszd be az újat, nyomd meg a Kapcsolat tesztelése gombot. |
| `noWebshopConnection` | A kulcs nem webshop-kapcsolathoz tartozik (például egy sima API-kulcs). | A kulcsot a Beállítások → Webshop kapcsolatok oldalon hozd létre. |
| `connectionDisabled` | A kapcsolatot bontották („Bontva”). | Hozz létre új kapcsolatot. |
| `insufficientScope` | A kulcsnak nincs jogosultsága ehhez a híváshoz. | A kapcsolathoz generált kulcsot használd. |
| `validationFailed`, `unsupportedSchemaVersion`, `invalidJson` | Az InvoHub elutasította a küldött adatot. Nem próbálkozik újra; állapot: Sikertelen. | Frissítsd a bővítményt; nézd meg a naplót és a rendelés adatait (például hiányzó pénznem). |
| `payloadTooLarge` (413) | A rendelés meghaladja a 256 KB-ot. | Nem próbálkozik újra; fordulj az ügyfélszolgálathoz. |
| `orderInProgress` (409) | Ugyanazt a rendelést éppen feldolgozzák. | Automatikusan újrapróbálja. |
| `rateLimited` (429), HTTP 5xx vagy hálózati hiba | Átmeneti. | Automatikusan újrapróbálja. |
| „Could not reach InvoHub” | A tárhely tiltja a kimenő HTTPS-t, vagy DNS/TLS gond van. | Ellenőrizd a tűzfalat, és hogy a szerverről elérhető-e a `https://app.invohub.hu`. |

**Beragadt, sorban álló rendelések.** A rendelés **Sorban** állapotban maradhat, ha a háttérfeladatok nem futnak (letiltott vagy blokkolt WP-Cron, hibás Action Scheduler). Ha egy rendelés legalább 30 perce sorban áll, és nincs hozzá ütemezett feladat, a dobozában megjelenik a **Számla újraküldése** gomb. Először ellenőrizd, hogy a WordPress cron vagy egy valódi cron indítja-e a `wp-cron.php`-t, és nézd meg a **WooCommerce → Állapot → Ütemezett műveletek** listát (`invohub` csoport).

**Egyéb.** Az „Elküldve” állapotú, számlaszám nélküli rendelés teszt módú szárazfutás volt. Az InvoHubban kiállított vázlatot a bővítmény nagyjából egy órán belül észleli. Ha a pénztárban nem jön az automatikus kitöltés, nézd meg, hogy a „Cégmezők a pénztárban” be van-e kapcsolva, és hogy klasszikus pénztárat használsz-e.

## Eltávolítás

A bővítmény kikapcsolása csak a napi napló-takarítást állítja le; az adatok megmaradnak. A bővítmény **törlése** a Bővítmények oldalról eltávolítja a bővítmény összes beállítását (a mentett API-kulcsot is), törli az `invohub_log` táblát, és megszünteti az ütemezett műveleteit. A rendelések `_invohub_*` meta adatai (például számlaszám, állapot) szándékosan megmaradnak. Az InvoHubban lévő számlákat és vázlatokat ez nem érinti. A kulcs érvénytelenítéséhez nyomd meg az InvoHubban a kapcsolaton a **Kapcsolat bontása** gombot (a kulcs azonnal megszűnik; a számláid és vázlataid megmaradnak). A `wp-config.php`-ban megadott kulcsot kézzel kell törölni abból a fájlból.
