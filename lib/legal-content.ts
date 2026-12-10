// lib/legal-content.ts
// Public legal texts of the InvoHub website: ÁSZF, privacy notice, cookie notice
// and imprint. The provider's company details come from lib/legal/provider.ts;
// while any required detail is missing, every document is marked as a draft and
// shows "[KITÖLTENDŐ]" where the value belongs.
//
// NEEDS SIGN-OFF: legal. Any change to this text needs the owner's (and the
// lawyer's) approval before merge. The Hungarian version is binding; the
// English one is a convenience translation.
import {
  HOSTING_PROVIDER,
  PROVIDER,
  missingProviderFields,
  providerValue,
  type ProviderDetails,
} from "@/lib/legal/provider";

export type LegalDocumentId = "terms" | "privacy" | "cookies" | "imprint";

export type LegalDocument = {
  title: string;
  updated: string;
  /** True while any required provider detail is missing. */
  draft: boolean;
  sections: { heading: string; body: string }[];
};

type LegalLocale = "hu" | "en";

/** Same constants the code uses, so the notice cannot drift from behaviour. */
const PARTNER_SEARCH_LOG_DAYS = 90; // lib/partners/audit.ts AUDIT_RETENTION_DAYS
const INVOICE_RETENTION_YEARS = 8; // lib/account/retention.ts
const ANALYTICS_RETENTION_MONTHS = 12; // lib/analytics/retention.ts EVENT_RETENTION_DAYS = 365
const APP_URL = "www.invohub.hu";

const lines = (...items: string[]) => items.join("\n");
const bullets = (...items: string[]) => items.map((item) => `• ${item}`).join("\n");

function build(locale: LegalLocale, p: ProviderDetails): Record<LegalDocumentId, LegalDocument> {
  const v = providerValue;
  const draft = missingProviderFields(p).length > 0;
  const days = v(p.complaintResponseDays);
  const contactEmail = v(p.email);
  const privacyEmail = v(p.privacyEmail);
  const name = v(p.companyName);

  if (locale === "hu") {
    const updated = draft
      ? "Tervezet – a szolgáltatói adatok kitöltéséig nem hatályos"
      : `Hatályos: ${p.effectiveDate}`;
    const draftNotice = {
      heading: "Figyelem: tervezet",
      body: "JOGI TERVEZET: a szolgáltató adatai még hiányoznak, ezért ez a szöveg nem hatályos. Hatálybalépés előtt a Szolgáltató és jogi képviselője jóváhagyja.",
    };
    const withNotice = (sections: LegalDocument["sections"]) =>
      draft ? [draftNotice, ...sections] : sections;

    const providerBlock = lines(
      `Cégnév: ${name}`,
      `Székhely: ${v(p.registeredOffice)}`,
      ...(p.postalAddress ? [`Levelezési cím: ${p.postalAddress}`] : []),
      `Cégjegyzékszám: ${v(p.companyRegistrationNumber)} (nyilvántartja: ${v(p.registryCourt)})`,
      `Adószám: ${v(p.taxNumber)}`,
      ...(p.euVatNumber ? [`Közösségi adószám: ${p.euVatNumber}`] : []),
      `Képviseli: ${v(p.representative)}`,
      `E-mail: ${contactEmail}`,
      ...(p.phone ? [`Telefon: ${p.phone}`] : []),
    );

    return {
      imprint: {
        title: "Impresszum",
        updated,
        draft,
        sections: withNotice([
          {
            heading: "A szolgáltató adatai",
            body: lines(
              "Az InvoHub szolgáltatás (www.invohub.hu, app.invohub.hu és az InvoHub mobilalkalmazás) üzemeltetője:",
              providerBlock,
            ),
          },
          {
            heading: "Tárhelyszolgáltató",
            body: lines(
              `Név: ${HOSTING_PROVIDER.name}`,
              `Cím: ${HOSTING_PROVIDER.address}`,
              `E-mail: ${HOSTING_PROVIDER.email}`,
              `Web: ${HOSTING_PROVIDER.web}`,
            ),
          },
          {
            heading: "Kapcsolódó dokumentumok",
            body: "A szolgáltatás igénybevételének feltételeit az Általános Szerződési Feltételek (www.invohub.hu/aszf), a személyes adatok kezelését az Adatkezelési tájékoztató (www.invohub.hu/adatkezeles) tartalmazza.",
          },
        ]),
      },

      terms: {
        title: "Általános Szerződési Feltételek (ÁSZF)",
        updated,
        draft,
        sections: withNotice([
          {
            heading: "1. A Szolgáltató és az ÁSZF hatálya",
            body: lines(
              `1.1. A szolgáltatást a ${name} (a továbbiakban: Szolgáltató) nyújtja. A Szolgáltató adatai:`,
              providerBlock,
              "1.2. Az ÁSZF az InvoHub webes és mobil számlázó szolgáltatás (a továbbiakban: Szolgáltatás) igénybevételének feltételeit tartalmazza. Az ÁSZF a Szolgáltató és a Szolgáltatást regisztrációval igénybe vevő vállalkozás (a továbbiakban: Felhasználó) között létrejövő szerződés (a továbbiakban: Szerződés) része.",
              "1.3. A Szerződésre a magyar jog, különösen a Polgári Törvénykönyvről szóló 2013. évi V. törvény (Ptk.) és az elektronikus kereskedelmi szolgáltatásokról szóló 2001. évi CVIII. törvény (Ekertv.) irányadó.",
            ),
          },
          {
            heading: "2. Kik vehetik igénybe a Szolgáltatást",
            body: lines(
              "2.1. A Szolgáltatás kizárólag gazdasági tevékenységük körében eljáró vállalkozások – egyéni vállalkozók, gazdasági társaságok és más adóalanyok – részére szól. A Felhasználó a regisztrációval kijelenti, hogy a Szolgáltatást önálló foglalkozása vagy gazdasági tevékenysége körében veszi igénybe.",
              "2.2. A Felhasználó nem minősül fogyasztónak, ezért a fogyasztó és a vállalkozás közötti szerződések részletes szabályairól szóló 45/2014. (II. 26.) Korm. rendelet – így a fogyasztót megillető 14 napos elállási jog – a Szerződésre nem alkalmazandó.",
              "2.3. A Felhasználó nevében regisztráló személy kijelenti, hogy a Felhasználó képviseletére jogosult.",
            ),
          },
          {
            heading: "3. A szerződéskötés menete (Ekertv. 5. §)",
            body: lines(
              "3.1. Regisztráció: a Felhasználó a www.invohub.hu oldalon vagy a mobilalkalmazásban megadja a nevét, e-mail-címét és jelszavát, elfogadja az ÁSZF-et, majd a „Regisztráció” gombra kattint. A Szerződés a fiók létrejöttével jön létre; a fiók létrejöttét az alkalmazás azonnal megjeleníti.",
              "3.2. Az adatbeviteli hibákat a Felhasználó a regisztráció elküldése előtt az űrlap mezőiben, utána a Beállítások menüben bármikor javíthatja.",
              "3.3. A Szerződés magyar nyelven, elektronikus úton jön létre, nem minősül írásba foglalt szerződésnek, és a Szolgáltató nem iktatja; az ÁSZF mindenkor hatályos szövege a www.invohub.hu/aszf oldalon érhető el, és onnan menthető, nyomtatható.",
              "3.4. A Szolgáltató magatartási kódexnek nem vetette alá magát.",
            ),
          },
          {
            heading: "4. A Szolgáltatás tartalma",
            body: lines(
              "4.1. Az InvoHub számlák és más bizonylatok (díjbekérő, előlegszámla, sztornó és helyesbítő számla, nyugta) kiállítását, tárolását, küldését, valamint a NAV Online Számla rendszerébe történő adatszolgáltatást segítő szoftver. A Szolgáltatás egyes funkciói (például bankkivonat-importálás és -párosítás, AI-asszisztens) fokozatosan, nem minden fiókban egyszerre válnak elérhetővé; az elérhető funkciókat a Felhasználó a fiókjában látja.",
              "4.2. A Szolgáltatás technikai eszköz. Nem minősül adó- vagy jogi tanácsadásnak, könyvvitelnek, és nem helyettesíti a Felhasználó saját ellenőrzését.",
              "4.3. A NAV-adatszolgáltatáshoz a Felhasználó a saját NAV Online Számla technikai felhasználójának adatait adja meg. A Szolgáltató ezeket titkosítva tárolja, és kizárólag a Felhasználó adatszolgáltatásához használja.",
            ),
          },
          {
            heading: "5. Csomagok, díjak és fizetés",
            body: lines(
              "5.1. A Szolgáltatás díjmentes (Ingyenes) és fizetős csomagokban vehető igénybe. Az egyes csomagok díját, a havi és éves fizetési időszakot, valamint a csomagokba tartozó funkciókat és korlátokat a www.invohub.hu/arak oldalon közzétett árlap tartalmazza, amely az ÁSZF elválaszthatatlan része. A díjak nettó összegek, amelyeket a mindenkori általános forgalmi adó terhel.",
              "5.2. Az Ingyenes csomagban naptári hónaponként korlátozott számú bizonylat állítható ki. A sztornó és a helyesbítő számla a keret elérése után is mindig kiállítható. A keret elérése a már kiállított bizonylatok megtekintését, letöltését, küldését, exportálását és NAV-adatszolgáltatását nem érinti.",
              "5.3. Fizetős csomagra a Felhasználó a webes felületen, a Beállítások → Előfizetés oldalon fizethet elő. A díjat a Stripe Payments Europe Ltd. (Írország) fizetési szolgáltató szedi be bankkártyáról; a kártyaadatokat a Felhasználó közvetlenül a Stripe fizetőoldalán adja meg, azokat a Szolgáltató nem látja és nem tárolja. A díj a választott időszakra előre esedékes, forintban.",
              "5.4. A fizetős előfizetés az időszak végén automatikusan, azonos időszakra megújul, és a Stripe a tárolt kártyát terheli, amíg a Felhasználó le nem mondja. A következő terhelés napja a Beállítások → Előfizetés oldalon látható.",
              "5.5. Az előfizetés bármikor lemondható az „Előfizetés kezelése” gombbal. A lemondás a már kifizetett időszak végén lép hatályba, addig a fizetős csomag elérhető; a fennmaradó időre időarányos visszatérítés nem jár. Ezután a fiók az Ingyenes csomagra kerül, az adatok és a kiállított bizonylatok megmaradnak.",
              "5.6. Csomagváltáskor a díjkülönbözetet a Stripe időarányosan számolja el. Magasabb csomagra váltáskor az új csomag azonnal elérhető.",
              "5.7. Sikertelen terhelés esetén a Stripe a terhelést újrapróbálja, és erről e-mailt küld. Az első sikertelen terheléstől számított 7 napig a fizetős csomag elérhető marad; ha a díj addig sem kerül kiegyenlítésre, a fiók a rendezésig az Ingyenes csomag szerint működik. Az adatok ekkor sem vesznek el.",
              "5.8. A Szolgáltató a díjakat a hatálybalépés előtt legalább 30 nappal, e-mailben és az alkalmazásban közölt értesítéssel módosíthatja. Az új díj a hatálybalépés utáni első megújítástól érvényes. Ha a Felhasználó nem fogadja el, a hatálybalépés előtt költségmentesen lemondhatja az előfizetést.",
              "5.9. A díjról a Szolgáltató számlát állít ki, amelyet a Felhasználó elektronikus úton kap meg; az ÁSZF elfogadásával a Felhasználó az elektronikus számla alkalmazását elfogadja. A Stripe által küldött fizetési visszaigazolás nem számla. A Felhasználó köteles helyes számlázási adatokat (név, cím, adószám) megadni.",
              "5.10. A béta-időszakban regisztrált Felhasználókra a www.invohub.hu/arak oldalon közzétett béta-feltételek vonatkoznak. Díj csak a Felhasználó kifejezett előfizetése után terhelhető.",
            ),
          },
          {
            heading: "6. A Felhasználó kötelezettségei",
            body: lines(
              "6.1. A Felhasználó felel a megadott cég-, partner- és számlaadatok valóságáért, a bizonylatok tartalmáért, az adózási beállítások (például áfakulcs, áfamentesség, fordított adózás) helyes megválasztásáért, valamint azért, hogy a NAV felé teljesített adatszolgáltatás sikerét ellenőrizze.",
              "6.2. A Felhasználó köteles a hozzáférési adatait (jelszó, API-kulcs, NAV technikai felhasználó) titokban tartani. A fiókjával végzett műveletekért – ide értve a meghívott munkatársak és könyvelők műveleteit is – a Felhasználó felel.",
              "6.3. Tilos a Szolgáltatást jogszabálysértő célra, más adatainak jogosulatlan gyűjtésére (például a partnerkereső tömeges lekérdezésére), a rendszer túlterhelésére vagy biztonsági réseinek kihasználására használni.",
            ),
          },
          {
            heading: "7. Rendelkezésre állás és felelősség",
            body: lines(
              "7.1. A Szolgáltató a Szolgáltatást a tőle elvárható gondossággal üzemelteti, de a folyamatos, hibamentes rendelkezésre állást nem garantálja. Karbantartásról, amennyiben lehetséges, előre értesít. A NAV rendszereinek elérhetetlenségéért a Szolgáltató nem felel.",
              "7.2. A Szolgáltató nem felel a Felhasználó által megadott hibás adatokból, a Felhasználó hibás adózási beállításaiból, valamint a hozzáférési adatok Felhasználó oldalán bekövetkezett illetéktelen felhasználásából eredő kárért.",
              "7.3. A Szolgáltató felelőssége – a szándékosan, súlyos gondatlansággal, illetve életben, testi épségben vagy egészségben okozott kár kivételével – a közvetlen, igazolt károkra, legfeljebb a kárt megelőző 12 hónapban a Felhasználó által a Szolgáltatónak megfizetett díj összegére korlátozódik.",
            ),
          },
          {
            heading: "8. Adatok, megőrzés, export",
            body: lines(
              "8.1. A Felhasználó adatai a Felhasználóéi. A Felhasználó számláit, nyugtáit, partnereit és termékeit bármikor exportálhatja.",
              "8.2. A személyes adatok kezelését az Adatkezelési tájékoztató (www.invohub.hu/adatkezeles) tartalmazza. A Felhasználó partnereinek (vevőinek) személyes adatait a Szolgáltató a Felhasználó megbízásából, adatfeldolgozóként kezeli; ennek feltételei az ÁSZF részét képezik.",
              `8.3. A kiállított számlákat a számvitelről szóló 2000. évi C. törvény 169. §-a alapján a kiállítás évének végétől számított ${INVOICE_RETENTION_YEARS} évig meg kell őrizni. A Szolgáltató ezért a fiók megszüntetése után is megőrzi a kiállított bizonylatokat ennyi ideig, és csak a jogszabályban előírt célra használja őket.`,
            ),
          },
          {
            heading: "9. A Szerződés időtartama és megszűnése",
            body: lines(
              "9.1. A Szerződés határozatlan időre jön létre.",
              `9.2. A Felhasználó a Szerződést bármikor, indoklás nélkül felmondhatja a fiók megszüntetésével vagy e-mailben (${contactEmail}).`,
              "9.3. A Szolgáltató a Szerződést 30 napos felmondási idővel, e-mailben mondhatja fel. Azonnali hatállyal akkor mondhatja fel, ha a Felhasználó a 6. pontban foglalt kötelezettségét súlyosan megszegi.",
              "9.4. Megszűnés előtt a Felhasználó exportálhatja az adatait. A 8.3. pont szerinti megőrzés a megszűnés után is fennáll.",
            ),
          },
          {
            heading: "10. Az ÁSZF módosítása",
            body: "A Szolgáltató az ÁSZF-et egyoldalúan módosíthatja. A módosításról a hatálybalépés előtt legalább 30 nappal e-mailben és az alkalmazásban értesíti a Felhasználót. Ha a Felhasználó a módosítást nem fogadja el, a hatálybalépésig a Szerződést költségmentesen felmondhatja; a Szolgáltatás további használata a módosítás elfogadásának minősül. Jogszabályváltozásból vagy hatósági előírásból eredő módosítás rövidebb határidővel is hatályba léphet.",
          },
          {
            heading: "11. Panaszkezelés és jogviták",
            body: lines(
              `11.1. Panaszt, hibabejelentést és kérdést e-mailben (${contactEmail})${p.phone ? `, telefonon (${p.phone})` : ""}${p.postalAddress ? ` vagy postai úton (${p.postalAddress})` : ""} lehet tenni.`,
              `11.2. A Szolgáltató a panaszt a beérkezésétől számított ${days} napon belül érdemben megvizsgálja, és a választ e-mailben megküldi.`,
              "11.3. A felek a vitás kérdéseket elsősorban egyeztetéssel rendezik. Ennek sikertelensége esetén a hatáskörrel és illetékességgel rendelkező magyar bíróság jár el.",
            ),
          },
        ]),
      },

      privacy: {
        title: "Adatkezelési tájékoztató",
        updated,
        draft,
        sections: withNotice([
          {
            heading: "1. Az adatkezelő",
            body: lines(
              `Az InvoHub szolgáltatással összefüggő adatkezelés adatkezelője a ${name} (a továbbiakban: Szolgáltató).`,
              providerBlock,
              `Adatvédelmi kérdésekben: ${privacyEmail}`,
              p.dpo === "none"
                ? "A Szolgáltató nem jelölt ki adatvédelmi tisztviselőt, mert erre a GDPR 37. cikke szerint nem köteles."
                : `Adatvédelmi tisztviselő: ${v(p.dpo)}`,
            ),
          },
          {
            heading: "2. Fiók és szolgáltatásnyújtás",
            body: lines(
              "Adatok: név, e-mail-cím, jelszó (csak titkosított lenyomatként), nyelvi és értesítési beállítások, a Felhasználó cégadatai, a meghívott munkatársak és könyvelők neve és e-mail-címe.",
              "Cél: a fiók létrehozása, a Szolgáltatás nyújtása, kapcsolattartás.",
              "Jogalap: szerződés teljesítése (GDPR 6. cikk (1) b)).",
              "Megőrzés: a fiók megszüntetéséig. A megszüntetett fiók bejelentkezési adatait a Szolgáltató anonimizálja; a 3. pontban írt bizonylatok megőrzése ezt követően is fennáll.",
            ),
          },
          {
            heading: "3. Bizonylatok és partneradatok",
            body: lines(
              "Adatok: a Felhasználó által kiállított és befogadott bizonylatok, partnerek (vevők, köztük magánszemély vevők neve, címe, e-mail-címe), termékek, banki kivonatok importált tranzakciói.",
              "A Felhasználó partnereinek adatai tekintetében a Felhasználó az adatkezelő, a Szolgáltató a Felhasználó megbízásából adatfeldolgozóként jár el (GDPR 28. cikk), és az adatokat kizárólag a Szolgáltatás nyújtására használja.",
              `A Felhasználó saját számviteli bizonylatait a Szolgáltató jogi kötelezettség alapján (GDPR 6. cikk (1) c), a számvitelről szóló 2000. évi C. törvény 169. §) a kiállítás évének végétől számított ${INVOICE_RETENTION_YEARS} évig megőrzi, a fiók megszüntetése után is.`,
            ),
          },
          {
            heading: "4. NAV-adatszolgáltatás és adószám-ellenőrzés",
            body: lines(
              "A Felhasználó által kiállított számlák adatait a Szolgáltató a Felhasználó megbízásából, a Felhasználó NAV technikai felhasználójával továbbítja a Nemzeti Adó- és Vámhivatal (NAV) Online Számla rendszerébe. A NAV önálló adatkezelő.",
              "Adószám megadásakor a Szolgáltató a NAV nyilvános adózói lekérdezésével ellenőrzi az adószámot, és a nyilvános adatokat (név, adószám, cím, adózói típus) a partnerkereső gyorsabb működéséhez cégadatbázisban tárolja. Jogalap: jogos érdek (GDPR 6. cikk (1) f)), a vevőadatok pontos kitöltése. Egyéni vállalkozót a cégadatbázis név szerint nem listáz, csak pontos adószámra jelenít meg.",
              "A közös cégadatbázist a Szolgáltató naponta korlátozott számban, a NAV nyilvános adózói lekérdezésével, a felhasználók partnereinek adószáma alapján is frissíti. Ebből a forrásból csak cégek kerülnek a cégadatbázisba, egyéni vállalkozók nem. A partneradatokból csak az adószám törzsszáma kerül lekérdezésre; az nem kerül nyilvánosságra, hogy melyik felhasználó partneréről van szó.",
              "Cégnév szerinti kereséskor a Szolgáltató a keresett kifejezést (felhasználói azonosító és más adat nélkül) a GLEIF (Global Legal Entity Identifier Foundation, Bázel, Svájc) nyilvános LEI-adatbázisának küldi, és a találatokat (cégnév, székhely, cégjegyzékszám) megjeleníti. A GLEIF-adatok nyilvánosak (CC0). Svájcba az Európai Bizottság megfelelőségi határozata alapján történik az adattovábbítás. Egyéni vállalkozót ebből a forrásból a Szolgáltató nem jelenít meg. Jogalap: jogos érdek (GDPR 6. cikk (1) f)), a vevőadatok gyors kitöltése.",
              `Bármely cég kérheti a közös cégadatbázisból való kizárását e-mailben (${privacyEmail}). Kizárás után adatai törlődnek a cégadatbázisból, és oda többé nem kerülnek vissza; a pontos adószámra adott NAV-válasz a kérdező felhasználónak továbbra is megjelenik, de a Szolgáltató azt nem tárolja.`,
              `A partnerkereső használatáról a Szolgáltató visszaélés-megelőzési célból naplót vezet (kereső felhasználó, keresett kifejezés legfeljebb 64 karakterben, időpont). Jogalap: jogos érdek. Megőrzés: ${PARTNER_SEARCH_LOG_DAYS} nap.`,
            ),
          },
          {
            heading: "5. AI-asszisztens",
            body: lines(
              `Az AI-asszisztens csak azoknál a felhasználóknál működik, akiknek a fiókjában elérhető, és akik az első használat előtt ehhez kifejezetten hozzájárultak. A hozzájárulás bármikor visszavonható e-mailben (${privacyEmail}); az asszisztens nélkül a Szolgáltatás minden más funkciója használható.`,
              "Az asszisztens a kérés megválaszolásához a Felhasználó üzenetét, a beszélgetés korábbi üzeneteit és a válaszhoz szükséges fiókadatokat (például számlák, partnerek, termékek) továbbítja az OpenAI-nak, mint adatfeldolgozónak. Diktáláskor a hangfelvételt átírásra továbbítja; a hangot és az átírt szöveget a Szolgáltató nem tárolja.",
              "Az OpenAI-t a Szolgáltató arra utasítja, hogy a kéréseket ne tárolja és modelltanításra ne használja. Jelszót, API-kulcsot és NAV-kulcsot a rendszer a továbbítás előtt kiszűr.",
              "Az asszisztens önállóan nem állít ki, nem küld el és nem módosít semmit: minden ilyen művelethez a Felhasználó megerősítése kell. Automatizált döntéshozatal nem történik.",
              "Jogalap: hozzájárulás (GDPR 6. cikk (1) a)) és szerződés teljesítése. Megőrzés: a beszélgetéseket a Felhasználó törléséig tároljuk, a törlés végleges.",
            ),
          },
          {
            heading: "6. Előfizetés és fizetés (Stripe)",
            body: lines(
              "A fizetős előfizetések díját a Stripe Payments Europe Ltd. (Írország) szedi be. A Szolgáltató a Stripe-nak a fiók e-mail-címét, nevét, belső azonosítóját, a választott csomagot és fizetési időszakot adja át. A bankkártyaadatokat a Felhasználó közvetlenül a Stripe-nak adja meg; ezeket a Szolgáltató nem kapja meg. A Stripe csalásmegelőzési és pénzügyi szabályozási kötelezettségei körében önálló adatkezelő (https://stripe.com/privacy).",
              "Az InvoHub a Stripe ügyfél- és előfizetés-azonosítót, a csomagot, az előfizetés állapotát, az időszak végét és a sikertelen fizetés kezdetét tárolja.",
              `Jogalap: szerződés teljesítése (GDPR 6. cikk (1) b)); a díjról kiállított számla megőrzése jogi kötelezettség (GDPR 6. cikk (1) c)), ${INVOICE_RETENTION_YEARS} év.`,
            ),
          },
          {
            heading: "7. Technikai adatok és biztonság",
            body: lines(
              "Bejelentkezéskor a munkamenethez a Szolgáltató az IP-címet és a böngésző azonosítóját tárolja a munkamenet lejártáig, a fiók védelme érdekében (jogos érdek). A tárhelyszolgáltató a működéshez szükséges technikai naplókat a saját szabályai szerinti rövid ideig őrzi.",
              "Az e-mail-értesítéseket (például számlaküldés, jelszó-visszaállítás) a Szolgáltató e-mail-kézbesítő szolgáltatón keresztül küldi.",
              "A sütikről a Cookie tájékoztató (www.invohub.hu/cookie-tajekoztato) szól. A Szolgáltató harmadik féltől származó analitikai vagy marketingkövetőt nem használ.",
            ),
          },
          {
            heading: "7/A. Használati statisztika és tevékenységnapló",
            body: lines(
              "A Szolgáltatás működtetése, biztonsága, hibáinak felderítése, ügyfélszolgálata és fejlesztése érdekében a Szolgáltató saját adatbázisában rögzíti, hogy a Felhasználó mikor és milyen funkciót használt (például regisztráció, bejelentkezés, bizonylat kiállítása, NAV-beküldés eredménye, bankkivonat importálása, AI-asszisztens művelete, előfizetés változása), a Felhasználó belső azonosítójához kötve.",
              "Az eseményekben a bizonylatok tartalma (összeg, sorszám, vevő, tételek), név, e-mail-cím, adószám, IP-cím és szabad szöveg nem szerepel, csak a művelet típusa, időpontja, a platform és kódolt jellemzők (például bizonylattípus, áfakezelés típusa, tételek száma).",
              "A nyilvános weboldal látogatottságát a Szolgáltató süti és eszközazonosító nélkül, összesítve méri. Az oldal betöltési sebességét a Vercel Speed Insights méri, süti nélkül, személyes azonosító nélkül.",
              "Az eseménynaplóhoz kizárólag a Szolgáltató kétlépcsős azonosítással védett adminisztrátorai férnek hozzá; a hozzáférés naplózott.",
              `Jogalap: jogos érdek (GDPR 6. cikk (1) f)), a Szolgáltatás működtetése és fejlesztése. Megőrzés: ${ANALYTICS_RETENTION_MONTHS} hónap, ezt követően csak a felhasználóhoz nem köthető napi összesítések maradnak meg. A fiók megszüntetésekor az események és a Felhasználó közötti kapcsolatot töröljük.`,
              `A Felhasználó ez ellen bármikor tiltakozhat e-mailben (${privacyEmail}); ezt követően eseményei a fiókjához nem köthető módon, csak összesítve kerülnek rögzítésre.`,
            ),
          },
          {
            heading: "8. Adatfeldolgozók és adattovábbítás",
            body: lines(
              bullets(
                "Vercel Inc. (USA) – tárhely és alkalmazásfuttatás",
                "Neon Inc. (USA) – adatbázis",
                "OpenAI – AI-asszisztens (csak hozzájárulás esetén)",
                "Stripe Payments Europe Ltd. (Írország) – előfizetési díj beszedése",
                "e-mail-kézbesítő szolgáltató – értesítések küldése",
              ),
              "Az Európai Gazdasági Térségen kívüli (USA) adattovábbítás az Európai Bizottság által elfogadott általános adatvédelmi kikötések, illetve – ahol a címzett tanúsított – az EU–USA adatvédelmi keret alapján történik.",
              "Személyes adatot a Szolgáltató nem ad el, és marketingcélra harmadik félnek nem ad át.",
            ),
          },
          {
            heading: "9. Az érintettek jogai",
            body: lines(
              `Az érintett kérheti a személyes adataihoz való hozzáférést, azok helyesbítését, törlését, kezelésének korlátozását, és élhet az adathordozhatósághoz való jogával; jogos érdeken alapuló adatkezelés ellen tiltakozhat, hozzájárulását bármikor visszavonhatja. Kérelmét e-mailben küldheti (${privacyEmail}); a Szolgáltató legfeljebb egy hónapon belül válaszol.`,
              "Panasz: Nemzeti Adatvédelmi és Információszabadság Hatóság (NAIH), 1055 Budapest, Falk Miksa utca 9–11., www.naih.hu, ugyfelszolgalat@naih.hu. Az érintett bírósághoz is fordulhat.",
            ),
          },
        ]),
      },

      cookies: {
        title: "Cookie tájékoztató",
        updated,
        draft,
        sections: withNotice([
          {
            heading: "1. Kategóriák",
            body: "A szükséges tárolás a munkamenet, a biztonság, a nyelv és a cookie-beállítás működéséhez kell. Az analitikai és marketing kategória alapértelmezetten tiltott, és csak külön hozzájárulással engedélyezhető.",
          },
          {
            heading: "2. Jelenlegi használat",
            body: "Az InvoHub harmadik féltől származó analitikai vagy marketing követőt nem telepít. A látogatottságot saját rendszerünk süti nélkül, összesítve méri, a betöltési sebességet a Vercel Speed Insights süti nélkül méri; ezek nem tárolnak és nem olvasnak ki adatot az eszközről. A cookie-választást az eszközön tároljuk, hogy a hozzájárulási panel ne jelenjen meg minden látogatáskor.",
          },
          {
            heading: "3. Beállítás módosítása",
            body: "A „Cookie-beállítások” gombbal a választás bármikor újranyitható és módosítható. Új követő bevezetése előtt ezt a tájékoztatót a követő szolgáltatójával, céljával, időtartamával és az esetleges adattovábbítással frissítjük.",
          },
        ]),
      },
    };
  }

  // English: convenience translation. The Hungarian version prevails.
  const updated = draft
    ? "Not yet in force – provider details pending"
    : `In force from ${p.effectiveDate} (Hungarian date)`;
  const prevails =
    "This is a convenience translation. The Hungarian version prevails.";
  const draftNotice = {
    heading: "Notice",
    body: "LEGAL DRAFT: provider details are still missing, so this text is not yet in force.",
  };
  const withNotice = (sections: LegalDocument["sections"]) =>
    draft ? [draftNotice, ...sections] : sections;
  const providerBlockEn = lines(
    `Company: ${name}`,
    `Registered office: ${v(p.registeredOffice)}`,
    `Company registration number: ${v(p.companyRegistrationNumber)} (${v(p.registryCourt)})`,
    `Tax number: ${v(p.taxNumber)}`,
    ...(p.euVatNumber ? [`EU VAT number: ${p.euVatNumber}`] : []),
    `Represented by: ${v(p.representative)}`,
    `E-mail: ${contactEmail}`,
    ...(p.phone ? [`Phone: ${p.phone}`] : []),
  );

  return {
    imprint: {
      title: "Imprint",
      updated,
      draft,
      sections: withNotice([
        { heading: "Service provider", body: providerBlockEn },
        {
          heading: "Hosting provider",
          body: lines(HOSTING_PROVIDER.name, HOSTING_PROVIDER.address, HOSTING_PROVIDER.email, HOSTING_PROVIDER.web),
        },
      ]),
    },
    terms: {
      title: "General Terms and Conditions",
      updated,
      draft,
      sections: withNotice([
        { heading: "Language", body: prevails },
        { heading: "1. Provider", body: providerBlockEn },
        {
          heading: "2. Business users only",
          body: "InvoHub is offered only to businesses (sole proprietors, companies and other taxable persons) acting within their business activity. Consumer withdrawal rules (Hungarian Government Decree 45/2014) do not apply.",
        },
        {
          heading: "3. Conclusion of the contract",
          body: "The contract is concluded on registration, in Hungarian, electronically; it is not a written contract and is not filed. Input errors can be corrected before submitting and later in Settings. The provider has not adopted a code of conduct.",
        },
        {
          heading: "4. The service",
          body: "InvoHub is software for issuing, storing and sending invoices and reporting them to NAV Online Számla. It is not tax or legal advice and does not replace the user's own checks. The user is responsible for the data, tax settings and NAV submissions.",
        },
        {
          heading: "5. Plans, fees and payment",
          body: "Free and paid plans; prices, limits and beta conditions are on www.invohub.hu/arak and form part of these terms. Paid plans are bought on the web, charged in advance by card through Stripe, renew automatically and can be cancelled at any time with effect at the end of the paid period (no pro-rata refund). After a failed payment the paid plan stays available for 7 days. Price changes are announced 30 days in advance. Invoices for fees are issued electronically.",
        },
        {
          heading: "6. Liability, data, termination",
          body: `Availability is not guaranteed. Liability is limited to direct, proven damage up to the fees paid in the previous 12 months, except for intentional or grossly negligent conduct and harm to life, body or health. Issued invoices are kept for ${INVOICE_RETENTION_YEARS} years as required by law. Either party may terminate; the provider with 30 days' notice. Changes to these terms are announced at least 30 days in advance.`,
        },
        {
          heading: "7. Complaints",
          body: `Complaints: ${contactEmail}. We reply within ${days} days. Hungarian law applies.`,
        },
      ]),
    },
    privacy: {
      title: "Privacy Notice",
      updated,
      draft,
      sections: withNotice([
        { heading: "Language", body: prevails },
        { heading: "1. Controller", body: lines(providerBlockEn, `Privacy contact: ${privacyEmail}`) },
        {
          heading: "2. What we process",
          body: `Account data, company and invoice data, partners (processed on the user's behalf as processor), NAV submissions, a shared public taxpayer directory from NAV (also refreshed daily, in limited numbers, from the tax numbers of users' partners; companies only, never sole proprietors; any company can ask by e-mail for exclusion, after which its data is deleted and not added again), company-name searches sent without any user identifier to the public GLEIF LEI database (Global Legal Entity Identifier Foundation, Basel, Switzerland; EU adequacy decision; public CC0 data; sole proprietors are not shown), a partner-search log kept for ${PARTNER_SEARCH_LOG_DAYS} days, AI assistant conversations (only with consent), session security data, and a product-usage event log (which feature was used when, linked to the account id, never invoice content, names, e-mails or IPs; legitimate interest; kept 12 months, then only anonymous daily counts; you can object by e-mail). Website visits are counted without cookies; page speed is measured by Vercel Speed Insights without cookies. Issued invoices are kept for ${INVOICE_RETENTION_YEARS} years.`,
        },
        {
          heading: "3. Processors",
          body: "Vercel (hosting), Neon (database), OpenAI (AI assistant, consent only), Stripe (subscription payments), an e-mail delivery provider. Transfers to the USA rely on the EU Standard Contractual Clauses or the EU–US Data Privacy Framework.",
        },
        {
          heading: "4. Your rights",
          body: `Access, rectification, erasure, restriction, portability, objection and withdrawal of consent: ${privacyEmail}. Complaints: NAIH (www.naih.hu).`,
        },
      ]),
    },
    cookies: {
      title: "Cookie Notice",
      updated,
      draft,
      sections: withNotice([
        {
          heading: "Current categories",
          body: "Essential storage supports sessions, security, language and consent settings. Analytics and marketing default to denied. InvoHub installs no third-party analytics or marketing trackers; visits are counted first-party and page speed is measured by Vercel Speed Insights, both without cookies or device storage. Preferences can be reopened at any time.",
        },
      ]),
    },
  };
}

export function getLegalDocument(
  id: LegalDocumentId,
  language: string,
  details: ProviderDetails = PROVIDER,
): LegalDocument {
  return build(language.startsWith("hu") ? "hu" : "en", details)[id];
}
