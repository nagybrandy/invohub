# Redesign 2026-11 – jelentés

PR: https://github.com/nagybrandy/invohub/pull/96 (összefésülve 2026-11-04)
Éles deploy: https://invohub.vercel.app (utolsó éles deploy 2026-11-04 14:58 CET, a merge után; `/` és `/login` 200)
Adatbázis: a 0014 és 0015 migráció (csak ADD COLUMN) az éles Neon-on már érvényben van, a `db:push` „No changes detected".

## Mi változott
- **Alap:** új tokenek, betűtípusok, közös komponensek, alkalmazáskeret (tailwind a `./lib/ui` mappát is figyeli).
- **Publikus:** belépés, jelszó-visszaállítás, meghívó, nyitóoldal, blog, 404.
- **Listák:** Számlák, Nyugták, Partnerek, Termékek és részletek.
- **Főoldal:** értesítések, globális keresés.
- **Új számla / Új nyugta / szerkesztés:** egy oldalas szerkesztő; „Dátumok és fizetés" egysoros összegzés „Módosítás"-sal; az előnézet alapból zárt, „Előnézet" nyitja.
- **Beállítások:** minden oldal új keretben.
- **Számla testreszabása:** logó (monogram/nincs; méret, hely), márkaszín, betűstílus, elrendezés (Letisztult/Sávos/Keretes), megjelenő adatok, címke, lábléc, visszaállítás, minta PDF, valódi PDF előnézet. A régi felhasználók a régi (legacy) elrendezést kapják, amíg újat nem választanak.
- A kiállított számla megjelenése kiállításkor rögzül (snapshot).
- A „Kiküldve" státuszcímke „Fizetésre vár" lett.

## Képernyőképek (előtte/utána)
Utána: `docs/design/redesign-2026-11/final/` (1440 és 375, sötét mód: Főoldal, Számlák, Új számla). Referencia: `docs/design/redesign-2026-11/reference/`.
Korlátozás: a vizuális kör idején az éles DB még nem tartalmazta az új oszlopokat, ezért számlarészlet, kitöltött listák, PDF-előnézet és a Számla testreszabása nincs ellenőrizve – ezt a bevezetett séma mellett meg kell ismételni.

## Kimaradt (mert az app még nem tud ilyet)
- Saját logó feltöltése (a „Saját logó" kikapcsolt, rövid tippel).
- „Saját párosítás" betűstílus.
- A betűstílus-kártyák a saját PDF-betűtípust nem mutatják.
- A Főoldal RecentInvoices nincs összevonva a `components/lists`-szel (a törlés menü elveszne).

## Ellenőrzés
typecheck és teljes unit teszt zöld (423 suite). Compliance review: nincs high/medium találat; `lib/nav`, `lib/tax`, `lib/m2m`, ÁFA és sorszámozás nem változott.

## Nyitott kérdések a tulajdonosnak
- „KIÁLLÍTVA" chip a kiállított számlákon.
- A logó nincs a snapshotban – logófeltöltés előtt javítani kell.
- A vevő adószáma az új elrendezéseken mindig szerepel.
- Többes státuszszűrő (az API egyetlen státuszt támogat).
- Negyedéves váltó, NAV újraküldés és emlékeztető gombok a Főoldalon.
- Legacy elrendezés: a vevő adószáma elrejthető – adószakértői jóváhagyás kell.
- A sablon-befagyasztás és a sablon-mentés nincs egy tranzakcióban (alacsony, önjavító).
- A PDF-előnézet hibaüzenete angol.
