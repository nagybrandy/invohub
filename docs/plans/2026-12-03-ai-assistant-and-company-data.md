# AI-asszisztens a Főoldalon + cégadatok előtöltése (terv, 2026-12-03)

Tulajdonosi kérés (2026-12-03):
- Legyen a Főoldalon egy AI-ügynök, aki elvégzi, amit kérünk. Példa: „állítsd ki 8 napos határidővel a DigitalContonak számlát”.
- Ha valami hiányzik, kérdezzen vissza.
- Bármit tudjon az oldalon: képet feltölteni, számlaképet változtatni, és így tovább.
- Sok vállalkozás adata legyen alapból meglegyen, ne kelljen kézzel begépelni.

Ez a dokumentum a terv. A megvalósítás külön PR-okban jön (lásd §9).

---

## 1. Mit tud az asszisztens (v1)

A felület a Főoldal tetején egy „Mit szeretnél csinálni?” sáv. Beírásra vagy csatolásra kinyílik:
- asztali gépen egy jobb oldali panelben;
- telefonon egy teljes képernyős lapon.

Bárhonnan elérhető a ⌘K / Ctrl+K billentyűvel és a fejléc ✨ gombjával.

| Terület | Példák | Eszköz (tool) | Szint |
|---|---|---|---|
| Számla, díjbekérő, előleg | „állíts ki… 8 napos határidővel”, „másold a múlt havit” | `create_invoice_draft`, `update_invoice_draft`, `duplicate_invoice` | piszkozat |
| Kiállítás | „mehet”, „állítsd ki” | `request_finalize_invoice` | **megerősítés** |
| Küldés | „küldd el e-mailben” | `request_send_invoice` | **megerősítés** |
| Sztornó / helyesbítés | „sztornózd a 12-est” | `request_storno`, `create_modification_draft` | **megerősítés** / piszkozat |
| Fizetett | „a 7-es be lett fizetve tegnap” | `request_mark_paid` | **megerősítés** |
| Nyugta | „adj ki egy 5000 Ft-os nyugtát” | `create_receipt_draft`, `request_issue_receipt` | piszkozat / **megerősítés** |
| Partnerek, termékek | „vedd fel partnernek a 12345678-et” | `search_partners`, `lookup_company`, `upsert_partner`, `upsert_product` | írás (visszavonható) |
| Lekérdezés | „mennyi a kintlévőség?”, „ki nem fizetett?” | `list_invoices`, `get_dashboard_summary`, `get_invoice` | olvasás |
| Számlakép | „legyen a letisztult számlakép” | `set_invoice_appearance` | írás (visszavonható) |
| Kép feltöltése | logó csatolása a chatbe | `upload_company_logo` | írás (a logófeltöltés funkcióra épül) |
| Beállítások | fizetési határidő, bankszámla, e-mail sablon | `update_billing_defaults`, `update_email_template` | írás (visszavonható) |
| Navigáció | „nyisd meg a nyugtákat” | `navigate` (csak `lib/navigation.ts` útvonalak) | — |

**Szándékosan kimarad (nem eszköz):**
- NAV technikai felhasználó és kapcsolók;
- API-kulcsok;
- fiók törlése;
- számlázási fiók tagjai és szerepkörei;
- jelszó és e-mail cím.

Ezekre a kérésekre az asszisztens a megfelelő beállítás oldalra navigál, és ott a felhasználó maga dönt.

## 2. Biztonsági alapelvek (nem alku tárgya)

1. **Visszafordíthatatlan műveletet csak a felhasználó kattintása indíthat.** Ilyen művelet:
   - kiállítás (sorszám és NAV-beküldés);
   - e-mail küldés;
   - sztornó;
   - fizetettnek jelölés;
   - nyugta kiadása.

   Az ilyen eszközök (`request_*`) nem hajtják végre a műveletet. Egy *függő műveletet* hoznak létre (szerveroldali token, 10 perc lejárat, pontos tartalom-hash-sel). A chatben egy kártya jelenik meg: a számla előnézete a vevővel, a tételekkel, a bruttó összeggel, a határidővel és a NAV-móddal.
   - Kiállítani csak a kártya „Kiállítás” gombjával lehet. A gomb meghívja a `POST /api/assistant/confirm`-ot.
   - A szerver újraellenőrzi a jogosultságot és a tartalom-hash-t (ha közben változott a piszkozat, újra meg kell erősíteni). Ezután **ugyanazt a meglévő szolgáltatásfüggvényt** hívja, mint a felület (`finalizeInvoice`, a küldés, a `createStornoInvoice`, …).
   - A modell szövege („igen, mehet”) önmagában soha nem erősít meg semmit.

   Így a felhasználó példája két lépés: az asszisztens előkészíti a piszkozatot, a felhasználó egy kattintással kiállítja. Ha később kell, egy *opt-in* beállítás („Kiállítás megerősítés nélkül, ha minden adat megvan”) külön tulajdonosi döntés. Ez NAV-érintett, ezért nem v1.
2. **Hatókör.**
   - Minden eszköz a `requireSession()` által adott aktív számlázási fiókban fut, a szerepkör-ellenőrzéssel együtt (könyvelő vagy tulajdonos).
   - A modell soha nem kap és nem ad meg `userId`-t, csak azonosítókat, amelyeket a szerver feloldott.
3. **Prompt injection.**
   - Partnernevek, tételszövegek, e-mail sablonok és feltöltött fájlok *adatként* mennek a modellnek, jelölt blokkban.
   - A visszafordíthatatlan műveletek az 1. pont miatt injection esetén sem futhatnak le.
   - Az eszközök bemenetét Zod sémák validálják. Az ismeretlen mezőket elutasítjuk.
4. **NAV.**
   - Az asszisztens nem hív NAV-ot közvetlenül.
   - A kiállítás a meglévő úton megy, a fiók NAV-módjában (demó, teszt vagy éles, ahogy be van állítva).
   - Az éles NAV-ot továbbra is a `NAV_PRODUCTION_ENABLED` szerverkapcsoló védi.
5. **Költség és visszaélés.**
   - Kérés-limit fiókonként (a v1 Neon-alapú rate-limit mintájára, #111).
   - Napi tokenkeret fiókonként.
   - Kill switch: `ASSISTANT_ENABLED`.
   - A modell neve környezeti változó: `OPENAI_MODEL`.
6. **Napló.**
   - Minden eszközhívás (név, validált bemenet, eredmény, időbélyeg, felhasználó) az `assistant_action` táblába kerül.
   - A megerősített műveletek a függő token azonosítójával együtt kerülnek be.

## 3. Adatvédelem (jogi jóváhagyás kell az élesítés előtt)

- Az OpenAI **adatfeldolgozó** lesz: partner- és számlaadatok mennek hozzá. Az élesítés előtt:
  - frissíteni kell az adatkezelési tájékoztatót és az ÁSZF adatfeldolgozó-listáját;
  - adatfeldolgozói szerződés (DPA) kell az OpenAI-jal;
  - ügyvéd és DPO jóváhagyása kell (a meglévő jogi-tervezet tétel része).
- A hívásokban `store: false`. Csak a feladathoz szükséges mezők mennek ki: adószám, név, cím, tételek. Bankszámlaszám nem megy, csak ha az a kérés tárgya.
- Funkció-flag: amíg a jogi rész nincs kész, az asszisztens csak a tulajdonos fiókjában és a demó fiókokban kapcsolható be (`ASSISTANT_ALLOWED_ACCOUNTS`).
- A beszélgetések 30 napig maradnak meg a felhasználó saját előzményeként, utána törlődnek. A pontos időt az ügyvéd erősíti meg.

## 4. Architektúra

```
components/assistant/
  AssistantBar.tsx            Főoldal sáv (+ ⌘K)
  AssistantPanel(.web).tsx    beszélgetés: buborékok, streaming, csatolás
  cards/InvoiceDraftCard.tsx  előnézet + Kiállítás / Szerkesztés / Mégse
  cards/ConfirmActionCard.tsx általános megerősítő kártya
  cards/ChoiceCard.tsx        "melyik partnerre gondoltál?" gombokkal
hooks/useAssistant.ts         streamelt üzenetek, függő műveletek
app/api/assistant/
  chat+api.ts                 POST, SSE stream; requireSession; rate limit
  confirm+api.ts              POST {pendingId}; újraellenőriz, végrehajt
  upload+api.ts               kép/PDF feltöltés a beszélgetéshez
lib/assistant/
  tools/*.ts                  egy fájl = egy eszköz (Zod séma + execute)
  registry.ts                 eszközlista, szintek (read/draft/write/confirm)
  pending.ts                  függő műveletek: létrehozás, hash, lejárat
  run.ts                      ágens-ciklus (modell ↔ eszközök, max 8 kör)
  prompt.ts                   rendszerprompt (hu/en), adatblokk-jelölés
  openai-client.ts            vékony wrapper, könnyen mockolható
db/schema.ts (additív)
  assistant_conversation, assistant_message, assistant_pending_action,
  assistant_action
```

- **Modell-hívás:** a hivatalos `openai` npm csomag, az OpenAI tool-calling API-jával. A konkrét modellt a build idején választjuk ki és `OPENAI_MODEL`-ben rögzítjük. Kell hozzá tool-calling és képbemenet (logó, fotózott számla).
- **Eszközök = meglévő szolgáltatások.** Az eszközök a `lib/invoices/service.ts`, `lib/receipts/service.ts`, `lib/clients`, `lib/products` és `lib/company` függvényeit hívják, ugyanazzal a validációval, mint a v1 API (`app/api/v1/*`). Új üzleti logika nem kerül az asszisztensbe.
- **Hiányzó adat → visszakérdezés.**
  - Az eszközsémák kötelező mezői hiány esetén strukturált „mi hiányzik” választ adnak (`missing: ["lineItems"]`). A rendszerprompt előírja, hogy ilyenkor kérdezzen, ne találgasson.
  - Partner-feloldás sorrendje: saját partnerek (fuzzy, ékezetfüggetlen), céges könyvtár, NAV-lekérdezés adószám alapján. Több találatnál `ChoiceCard`, nulla találatnál megkérdezi az adószámot.
  - Az összeg, tétel vagy ÁFA-kulcs *soha* nem lehet kitalált. Ha nincs a kérésben és az előző számlákból sem egyértelmű, megkérdezi. Az előző számla tételeit felajánlhatja (a #106 partnerajánló logikája).
- **Példa-folyamat:** „állítsd ki 8 napos határidővel a digitalcontonak számlát”
  1. `search_partners("digitalconto")` → 1 találat.
  2. `get_partner_defaults` → az utolsó számla pénzneme, nyelve, fizetési módja és tételei.
  3. A modell visszakérdez: „Ugyanaz a tétel, mint legutóbb (Könyvelési díj, 50 000 Ft + ÁFA)?”
  4. A felhasználó: „igen”.
  5. `create_invoice_draft` (határidő = ma + 8 nap).
  6. `request_finalize_invoice` → előnézeti kártya.
  7. A felhasználó a kártyán a **Kiállítás** gombra kattint → `confirm` → `finalizeInvoice` → NAV a fiók módjában → visszajelzés a sorszámmal és a NAV-állapottal.

## 5. Cégadatok előtöltése („sok vállalkozás adata alapból legyen meg”)

Ami már megvan:
- Adószámra a NAV `queryTaxpayer` hivatalos nevet és címet ad (ingyenes).
- Az eredmény a `company_directory` táblába kerül, **minden fiók számára közösen**. Ez közhiteles nyilvántartási adat, így minden lekérdezés gyarapítja a könyvtárat.

Ami hiányzik: **névre keresés**. A NAV nem kínál névkeresést.

Lehetőségek:

| Forrás | Mit ad | Költség / feltétel | Megjegyzés |
|---|---|---|---|
| **Engedélyezett hazai cégadat-API** (pl. Opten, Céginformáció.hu, Bisnode/D&B) | név, adószám, székhely, státusz, névkeresés | fizetős, szerződés | **Javasolt.** Ez adja meg együtt a névkeresést és az adószámot. |
| OpenCorporates (a kódban már van rá csatlakozási pont) | név, cím, cégjegyzékszám | fizetős API-kulcs | **Adószámot nem ad.** A felhasználónak kell beírnia, utána a NAV kitölti a többit. |
| Nyílt állami tömeges adat | — | — | **Ellenőrizendő**, van-e magyar állami tömeges letöltés olyan licenccel, ami engedi az újrafelhasználást. Képernyő-lekaparást (scraping) nem csinálunk (ÁSZF- és GDPR-kockázat). |

Javasolt megoldás:
1. **Most, költség nélkül:** a könyvtár feltöltése a fiókok meglévő partnereinek adószámaiból egy háttérfeladattal. Napi limittel, a NAV teszt- és éles kvóta tiszteletben tartásával, csak cégek (egyéni vállalkozók személyes adataival óvatosan, lásd lent). Utána minden lekérdezés gyarapítja.
2. **Névkereséshez:** egy engedélyezett hazai cégadat-szolgáltató bekötése a meglévő `lib/company/search.ts` csatlakozási pontra. Kell hozzá a tulajdonos döntése és szerződése. A szolgáltató kulcsát a tulajdonos maga adja hozzá a Vercelhez.
3. **Az asszisztens** ugyanezt a keresést használja (`lookup_company`), így „a digitalcontonak” akkor is megtalálható, ha még nem partner.

Az egyéni vállalkozók neve és címe személyes adat. A közös könyvtárban csak a nyilvántartásból származó adat legyen (NAV, cégadat-szolgáltató). A felhasználók által begépelt magáncímek ne kerüljenek be. Ezt is az ügyvéd erősíti meg (§3).

## 6. Felület (Dóri dizájnjához igazodva)

- **Főoldal:** a fejléc alatt egy keskeny „Mit szeretnél csinálni?” mező ✨ ikonnal, 3 javaslat-chippel (pl. „Új számla”, „Ki nem fizetett?”, „Számlakép”). Fókuszra kinyílik a panel.
- **Panel:**
  - Buborékok, streamelt válasz, eszközhívás közben rövid állapot („Partnert keresek…”).
  - A kártyákon a Kiállítás gomb az elsődleges gomb.
  - Csatolás: kép vagy PDF, legfeljebb 5 MB.
  - Nyelv: a felület nyelve (hu/en), a számla nyelve külön.
- **Akadálymentesség:**
  - a panel `dialog`;
  - a stream `aria-live="polite"`;
  - a kártyák gombjai billentyűzettel is elérhetők;
  - Esc zár.

## 7. Tesztelés

- **Egység:**
  - minden eszköz sémája és hatóköre (más fiók adata soha);
  - a `pending.ts` (lejárat, hash-eltérés);
  - a `confirm` útvonal (rossz token, lejárt token, másik felhasználó);
  - rate limit és napi keret.
- **Ágens-ciklus mockolt modellel:** forgatókönyvek scriptelt tool-hívásokkal:
  - hiányzó tétel → kérdés;
  - két „Nagy” partner → `ChoiceCard`;
  - injection a partnernévben → nincs kiállítás kattintás nélkül.
- **Web E2E:** stubolt modell (env flag), a teljes kártya → Kiállítás út demó NAV-móddal.
- **Kézi eval script:** a tulajdonos futtatja valódi modellel (költség). Kb. 30 magyar és angol kérés, elvárt eszközsorrenddel.

## 8. Konfiguráció (a tulajdonos teendője)

- `OPENAI_API_KEY`: a tulajdonos adja hozzá a Vercelhez (Production, és ha kell, Preview). Az ügynökök kulcsot nem kezelnek.
- `OPENAI_MODEL`, `ASSISTANT_ENABLED`, `ASSISTANT_ALLOWED_ACCOUNTS`: nem titkos beállítások, a PR-ban dokumentálva.

## 9. Szeletek (1 szelet = 1 PR)

1. **Alapok:** additív séma, `openai-client` wrapper, registry, csak olvasó eszközök, chat API (SSE), panel és Főoldal sáv. Flag mögött.
2. **Piszkozatok:** számla, díjbekérő, előleg, nyugta piszkozat; partner- és termékeszközök; visszakérdezés; `ChoiceCard`.
3. **Megerősítéses műveletek:** függő műveletek, `confirm` útvonal, kártyák (kiállítás, küldés, sztornó, fizetett, nyugta). **NAV-érintett, tulajdonosi jóváhagyás a merge előtt.**
4. **Beállítások és számlakép:** számlakép, alapértelmezések, e-mail sablon; képfeltöltés (a logófeltöltés szelet után).
5. **Cégadatok:** könyvtár-feltöltő háttérfeladat; névkereső szolgáltató bekötése, ha a tulajdonos választott.
6. **Élesítés mindenkinek:** a jogi frissítés után (§3) a flag kinyitása.
