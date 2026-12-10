// lib/help/videos.ts
// Súgó / Videótár: the catalogue of the 15 most important how-to videos
// (loop-queue "Searchable video help centre"). Placeholders until the
// recordings exist: `videoUrl` stays null and the transcript is the narration
// script built from the steps. Content is Hungarian and English; every other
// interface language falls back to English.

export type HelpLang = "hu" | "en";
type Text2 = Record<HelpLang, string>;

export type HelpGroupId = "start" | "invoicing" | "receipts" | "nav" | "data" | "money" | "integrations";

export const HELP_GROUPS: { id: HelpGroupId; title: Text2 }[] = [
  { id: "start", title: { hu: "Kezdés", en: "Getting started" } },
  { id: "invoicing", title: { hu: "Számlázás", en: "Invoicing" } },
  { id: "receipts", title: { hu: "Nyugták", en: "Receipts" } },
  { id: "nav", title: { hu: "NAV", en: "NAV" } },
  { id: "data", title: { hu: "Partnerek és termékek", en: "Partners and products" } },
  { id: "money", title: { hu: "Pénzügyek", en: "Getting paid" } },
  { id: "integrations", title: { hu: "Összekötések és csapat", en: "Integrations and team" } },
];

export type HelpVideo = {
  id: string;
  group: HelpGroupId;
  title: Text2;
  summary: Text2;
  steps: Record<HelpLang, string[]>;
  /** Null until the recording exists; the screen then shows a placeholder. */
  videoUrl: string | null;
};

const v = (
  id: string,
  group: HelpGroupId,
  title: Text2,
  summary: Text2,
  steps: Record<HelpLang, string[]>,
): HelpVideo => ({ id, group, title, summary, steps, videoUrl: null });

export const HELP_VIDEOS: HelpVideo[] = [
  v(
    "company-profile",
    "start",
    { hu: "Első lépések: a céges profil", en: "First steps: your company profile" },
    {
      hu: "A számláidon megjelenő adatok: név, adószám, cím és bankszámlaszám.",
      en: "The details printed on your invoices: name, tax number, address and bank account.",
    },
    {
      hu: [
        "Nyisd meg a Beállítások › Céges profil oldalt.",
        "Írd be az adószámodat: a cégadatokat a rendszer kitölti helyetted.",
        "Ellenőrizd a címet, és add meg a bankszámlaszámodat.",
        "A Számlázási beállításokban válaszd ki az adózási módot és az alapértelmezett fizetési határidőt.",
        "Mentsd el: ezekkel az adatokkal indul minden új számla.",
      ],
      en: [
        "Open Settings › Company profile.",
        "Enter your tax number: the company details are filled in for you.",
        "Check the address and add your bank account number.",
        "In Billing settings, choose your tax regime and default payment term.",
        "Save: every new invoice starts with these details.",
      ],
    },
  ),
  v(
    "issue-invoice",
    "invoicing",
    { hu: "Számla kiállítása", en: "Issuing an invoice" },
    {
      hu: "Új számla a partner kiválasztásától a kiállításig, NAV-beküldéssel.",
      en: "A new invoice from choosing the partner to issuing it, with NAV reporting.",
    },
    {
      hu: [
        "Kattints az Új számla gombra.",
        "Válaszd ki a partnert, vagy keress rá név vagy adószám alapján.",
        "Add hozzá a tételeket: megnevezés, mennyiség, egységár és ÁFA-kulcs.",
        "Ellenőrizd a dátumokat és a fizetési módot a számla előnézetén.",
        "Kattints a Kiállítás gombra: a számla sorszámot kap, és a rendszer beküldi a NAV-nak.",
      ],
      en: [
        "Click New invoice.",
        "Choose the partner, or search by name or tax number.",
        "Add the line items: description, quantity, unit price and VAT rate.",
        "Check the dates and payment method on the invoice preview.",
        "Click Issue: the invoice gets its number and is reported to NAV.",
      ],
    },
  ),
  v(
    "proforma",
    "invoicing",
    { hu: "Díjbekérő és számla belőle", en: "Proforma and turning it into an invoice" },
    {
      hu: "Díjbekérőt küldesz, és a fizetés után egy kattintással számlát készítesz belőle.",
      en: "Send a proforma, then turn it into an invoice with one click once it is paid.",
    },
    {
      hu: [
        "Az új számla szerkesztőjében válaszd a Díjbekérő bizonylattípust.",
        "Töltsd ki úgy, mint egy számlát, és küldd el a partnernek.",
        "A díjbekérő nem kerül a NAV-hoz, és saját előtagot kap.",
        "Ha megérkezett a fizetés, nyisd meg a díjbekérőt, és kattints a Számla készítése ebből gombra.",
      ],
      en: [
        "In the new invoice editor, choose the Proforma document type.",
        "Fill it in like an invoice and send it to your partner.",
        "A proforma is not reported to NAV and has its own prefix.",
        "When the payment arrives, open the proforma and click Create invoice from this.",
      ],
    },
  ),
  v(
    "advance-invoice",
    "invoicing",
    { hu: "Előlegszámla és végszámla", en: "Advance invoice and final invoice" },
    {
      hu: "Előleget számlázol, majd a teljesítés után a végszámla levonja azt.",
      en: "Invoice an advance, then the final invoice deducts it after delivery.",
    },
    {
      hu: [
        "Az új számla szerkesztőjében válaszd az Előlegszámla típust.",
        "Add meg az előleg összegét, és állítsd ki.",
        "A teljesítés után nyisd meg az előlegszámlát, és kattints a Végszámla készítése gombra.",
        "A végszámla automatikusan levonja a már kiszámlázott előleget.",
      ],
      en: [
        "In the new invoice editor, choose the Advance invoice type.",
        "Enter the advance amount and issue it.",
        "After delivery, open the advance invoice and click Create final invoice.",
        "The final invoice deducts the advance automatically.",
      ],
    },
  ),
  v(
    "storno-and-correction",
    "invoicing",
    { hu: "Sztornó és helyesbítő számla", en: "Cancelling and correcting an invoice" },
    {
      hu: "Kiállított számlát nem lehet törölni: sztornóval érvényteleníted, helyesbítővel módosítod.",
      en: "An issued invoice cannot be deleted: cancel it with a storno or change it with a correction.",
    },
    {
      hu: [
        "Nyisd meg a kiállított számlát a Számlák listában.",
        "Hibás számlánál kattints a Sztornó gombra: a sztornó számla a NAV-hoz is bekerül.",
        "Ha csak egy adatot vagy tételt kell javítani, válaszd a Helyesbítő számla lehetőséget.",
        "A helyesbítő számlán csak az eltérést kell megadnod.",
      ],
      en: [
        "Open the issued invoice from the Invoices list.",
        "For a wrong invoice, choose Storno: the storno invoice is reported to NAV too.",
        "If only a detail or a line needs fixing, choose Correction invoice.",
        "On the correction invoice you only enter the difference.",
      ],
    },
  ),
  v(
    "send-invoice",
    "invoicing",
    { hu: "Számla küldése e-mailben és PDF-ben", en: "Sending an invoice by e-mail and as PDF" },
    {
      hu: "A számla PDF-jét közvetlenül az appból küldöd el, a levél szövegét testre szabhatod.",
      en: "Send the invoice PDF straight from the app, with an e-mail text you can customise.",
    },
    {
      hu: [
        "Nyisd meg a kiállított számlát.",
        "Kattints a Küldés gombra, és ellenőrizd a címzettet.",
        "A levél szövegét a Beállítások › E-mailek szövege oldalon módosíthatod.",
        "A PDF letöltése gombbal a számlát el is mentheted.",
      ],
      en: [
        "Open the issued invoice.",
        "Click Send and check the recipient.",
        "Change the e-mail text under Settings › E-mail texts.",
        "Use Download PDF to save the invoice as well.",
      ],
    },
  ),
  v(
    "receipt",
    "receipts",
    { hu: "Nyugta kiállítása", en: "Issuing a receipt" },
    {
      hu: "Nyugta magánszemélynek, külön munkafolyamatban, NAV-jelentéssel.",
      en: "A receipt for a private customer, in its own workflow, with NAV reporting.",
    },
    {
      hu: [
        "Nyisd meg a Nyugták oldalt, és kattints az Új nyugta gombra.",
        "Add meg a tételeket és a fizetési módot.",
        "Állítsd ki a nyugtát: sorszámot kap.",
        "Ha a vevő kéri, a nyugtát e-mailben is elküldheted.",
      ],
      en: [
        "Open Receipts and click New receipt.",
        "Enter the items and the payment method.",
        "Issue the receipt: it gets its number.",
        "If the customer asks, send the receipt by e-mail too.",
      ],
    },
  ),
  v(
    "nav-connection",
    "nav",
    { hu: "NAV-kapcsolat beállítása", en: "Setting up the NAV connection" },
    {
      hu: "A NAV technikai felhasználó megadása, hogy a számláid automatikusan a NAV-hoz kerüljenek.",
      en: "Adding your NAV technical user so your invoices are reported to NAV automatically.",
    },
    {
      hu: [
        "A NAV Online Számla oldalán hozz létre technikai felhasználót.",
        "Másold ki a felhasználónevet, a jelszót, az aláírókulcsot és a cserekulcsot.",
        "Nyisd meg a Beállítások › NAV oldalt, és illeszd be az adatokat.",
        "Kattints a kapcsolat ellenőrzésére: zöld jelzésnél kész vagy.",
      ],
      en: [
        "Create a technical user on the NAV Online Számla site.",
        "Copy the user name, password, signing key and exchange key.",
        "Open Settings › NAV and paste the details.",
        "Click the connection check: a green result means you are done.",
      ],
    },
  ),
  v(
    "partners",
    "data",
    { hu: "Partnerek kezelése", en: "Managing partners" },
    {
      hu: "Partnerek felvétele adószám alapján, és a számlázáskor automatikusan mentett vevők.",
      en: "Adding partners by tax number, and the buyers saved automatically while invoicing.",
    },
    {
      hu: [
        "Nyisd meg a Partnerek oldalt, és kattints az Új partner gombra.",
        "Írd be a cég nevét vagy adószámát: a cégadatokat a rendszer kitölti.",
        "Magánszemélynél elég a név és a cím.",
        "Számlázáskor az új vevőket a rendszer magától is elmenti.",
      ],
      en: [
        "Open Partners and click New partner.",
        "Type the company name or tax number: the details are filled in for you.",
        "For a private person, a name and address are enough.",
        "New buyers are also saved automatically while invoicing.",
      ],
    },
  ),
  v(
    "products",
    "data",
    { hu: "Termékek és szolgáltatások", en: "Products and services" },
    {
      hu: "Gyakran számlázott tételek mentése, hogy ne kelljen újra beírni őket.",
      en: "Save the items you invoice often so you never type them again.",
    },
    {
      hu: [
        "Nyisd meg a Termékek oldalt, és vegyél fel egy új tételt.",
        "Add meg a megnevezést, a mennyiségi egységet, az egységárat és az ÁFA-kulcsot.",
        "Számlázáskor kezdd el beírni a nevét, és válaszd ki a listából.",
      ],
      en: [
        "Open Products and add a new item.",
        "Enter the description, unit, unit price and VAT rate.",
        "While invoicing, start typing its name and pick it from the list.",
      ],
    },
  ),
  v(
    "recurring",
    "invoicing",
    { hu: "Ismétlődő számlák", en: "Recurring invoices" },
    {
      hu: "Havi vagy rendszeres számlák, amelyekből a rendszer magától piszkozatot készít.",
      en: "Monthly or regular invoices the app drafts for you automatically.",
    },
    {
      hu: [
        "A Számlák listában kattints az Ismétlődő számlák gombra.",
        "Hozz létre új sablont: partner, tételek és gyakoriság.",
        "Az esedékes napon a rendszer piszkozatot készít, erről értesítést kapsz.",
        "Nézd át a piszkozatot, és állítsd ki.",
      ],
      en: [
        "On the Invoices list, click Recurring invoices.",
        "Create a template: partner, items and frequency.",
        "On the due day the app creates a draft and notifies you.",
        "Review the draft and issue it.",
      ],
    },
  ),
  v(
    "payment-reminders",
    "money",
    { hu: "Fizetési emlékeztetők", en: "Payment reminders" },
    {
      hu: "Automatikus e-mail a partnernek, ha egy számla lejárt és még nincs kifizetve.",
      en: "An automatic e-mail to your partner when an invoice is overdue and unpaid.",
    },
    {
      hu: [
        "Nyisd meg a Beállítások › Kiküldés és emlékeztetők oldalt.",
        "Állítsd be, milyen gyakran és legfeljebb hányszor menjen emlékeztető.",
        "Az emlékeztető szövegét az E-mailek szövege oldalon szerkesztheted.",
        "A kifizetett számlákra nem megy emlékeztető.",
      ],
      en: [
        "Open Settings › Sending and reminders.",
        "Set how often reminders go out and how many at most.",
        "Edit the reminder text on the E-mail texts page.",
        "Paid invoices never get a reminder.",
      ],
    },
  ),
  v(
    "bank-statement",
    "money",
    { hu: "Banki kivonat és párosítás", en: "Bank statement and payment matching" },
    {
      hu: "A kivonat feltöltése után a beérkezett utalásokat a számláidhoz párosítjuk.",
      en: "After you upload a statement, incoming transfers are matched to your invoices.",
    },
    {
      hu: [
        "Töltsd le a kivonatot a netbankból XML (camt.053) vagy CSV formában.",
        "Nyisd meg a Banki kivonat oldalt, és töltsd fel a fájlt.",
        "Az egyértelmű egyezéseket a rendszer fizetettre állítja.",
        "A többit a Párosításra vár listában egy kattintással hagyod jóvá vagy utasítod el.",
      ],
      en: [
        "Download the statement from your online bank as XML (camt.053) or CSV.",
        "Open Bank statement and upload the file.",
        "Unambiguous matches are marked paid automatically.",
        "Approve or reject the rest with one click in the review list.",
      ],
    },
  ),
  v(
    "woocommerce",
    "integrations",
    { hu: "WooCommerce webshop összekötése", en: "Connecting a WooCommerce webshop" },
    {
      hu: "A webshop rendeléseiből számla vagy ellenőrizendő vázlat készül.",
      en: "Your webshop orders become invoices or drafts to review.",
    },
    {
      hu: [
        "Nyisd meg a Beállítások › Webshop kapcsolatok oldalt, és add hozzá a webshopot.",
        "Másold ki a megjelenő kulcsokat: a titkos kulcs csak egyszer látszik.",
        "Telepítsd a WordPressben az InvoHub bővítményt, és illeszd be a kulcsokat.",
        "A bizonytalan rendelések a Számlák › Webshop rendelések listába kerülnek ellenőrzésre.",
      ],
      en: [
        "Open Settings › Webshop connections and add your shop.",
        "Copy the keys shown: the secret key is shown only once.",
        "Install the InvoHub plugin in WordPress and paste the keys.",
        "Uncertain orders land in Invoices › Webshop orders for review.",
      ],
    },
  ),
  v(
    "invite-accountant",
    "integrations",
    { hu: "Könyvelő vagy munkatárs meghívása", en: "Inviting your accountant or a colleague" },
    {
      hu: "Hozzáférés adása a számlázófiókodhoz, jogosultsággal.",
      en: "Give access to your billing account, with a role.",
    },
    {
      hu: [
        "Nyisd meg a Beállítások › Számlázófiókok és hozzáférés oldalt.",
        "Írd be a meghívott e-mail-címét, és válassz szerepkört.",
        "A meghívott e-mailben kap egy linket, azzal csatlakozik.",
        "A hozzáférést bármikor módosíthatod vagy visszavonhatod.",
      ],
      en: [
        "Open Settings › Billing accounts and access.",
        "Enter the invitee's e-mail address and choose a role.",
        "They receive a link by e-mail and join with it.",
        "You can change or revoke access at any time.",
      ],
    },
  ),
];

export const helpLang = (language: string | undefined): HelpLang => (language?.toLowerCase().startsWith("hu") ? "hu" : "en");

/** Title, summary, steps and the placeholder transcript in the interface language (English fallback). */
export function helpVideoText(video: HelpVideo, language: string | undefined) {
  const lang = helpLang(language);
  return {
    title: video.title[lang],
    summary: video.summary[lang],
    steps: video.steps[lang],
    transcript: [video.summary[lang], ...video.steps[lang]].join(" "),
  };
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/**
 * Full-text search over title, summary, steps and transcript. Every word of
 * the query must match (accents and case ignored); title hits rank first.
 */
export function searchHelpVideos(query: string, language: string | undefined): HelpVideo[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return HELP_VIDEOS;
  const scored = HELP_VIDEOS.map((video, index) => {
    const text = helpVideoText(video, language);
    const title = fold(text.title);
    const body = fold([text.summary, ...text.steps, text.transcript].join(" "));
    if (!words.every((w) => title.includes(w) || body.includes(w))) return null;
    const score = words.filter((w) => title.includes(w)).length;
    return { video, score, index };
  }).filter((x): x is { video: HelpVideo; score: number; index: number } => x !== null);
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((x) => x.video);
}
