// lib/help/content-hidden.ts
// Videos 16-19: scripts prepared for features that are NOT live yet
// (docs/plans/2026-12-05-video-help-centre.md §3, "Prepared, hidden").
//
// status is "coming_soon" on purpose: every selector in lib/help/index.ts
// filters these out, so they never reach the TOC, the search index, related
// lists, HelpLink or the route (direct URL -> not-found). CLAUDE.md forbids
// presenting an unshipped feature as live. Flipping one to "live" belongs in
// that feature's own launch PR, together with a rewrite of the outline below
// against the shipped screens.
//
// TODO(needs-human-review): the transcripts below are outlines, not recorded
// scripts. appRoute "/dashboard" is a stand-in where the spec says "TBD".
import { ch, cue, defineVideo, steps } from "@/lib/help/build";

const L = (hu: string, en?: string) => ({ hu, en });

export const HIDDEN_VIDEOS = [
  defineVideo({
    id: "hv-16",
    slug: "barion-fizetesi-link",
    order: 16,
    topic: "sending",
    topicOrder: 3,
    title: L("Fizetési link Barionnal", "Payment link with Barion"),
    goal: L("Bankkártyás fizetési link készítése egy számlához.", "Create a card payment link for an invoice."),
    audience: L("Aki online fizetést is elfogadna.", "Someone who would also accept online payment."),
    prerequisites: [L("Barion-fiók és POS-kulcs; kiállított számla.", "A Barion account and POS key; an issued invoice.")],
    duration: "2:30",
    chapters: [
      ch("0:00", "Bevezető", "Introduction"),
      ch("0:20", "Barion összekapcsolása", "Connecting Barion"),
      ch("1:00", "Link létrehozása egy számlához", "Creating a link for an invoice"),
      ch("1:40", "Link elküldése", "Sending the link"),
      ch("2:05", "Fizetés visszaigazolása", "Payment confirmation"),
    ],
    transcript: [
      cue("0:00", "Ha a partnered bankkártyával fizetne, küldhetsz neki fizetési linket."),
      cue("0:20", "A Barion-kapcsolat beállítása."),
      cue("1:00", "Számla adatlapja, Továbbiak, Fizetési link."),
      cue("1:40", "A link másolása vagy elküldése a számlával."),
      cue("2:05", "Mi történik sikeres fizetés után."),
    ],
    steps: steps(
      ["Kapcsold össze a Barion-fiókodat.", "Connect your Barion account."],
      ["Nyisd meg a számlát.", "Open the invoice."],
      ["Válaszd a fizetési link lehetőséget.", "Choose the payment link option."],
      ["Küldd el a linket a partnernek.", "Send the link to the partner."],
      ["Ellenőrizd a fizetés állapotát.", "Check the payment status."],
    ),
    related: [],
    keywords: ["Barion", "fizetési link", "bankkártya", "kartyas fizetes", "online fizetés", "payment link"],
    appRoute: "/dashboard",
    status: "coming_soon",
  }),

  defineVideo({
    id: "hv-17",
    slug: "banki-kivonat-importalasa",
    order: 17,
    topic: "sending",
    topicOrder: 4,
    title: L("Banki kivonat importálása és befizetések párosítása", "Importing a bank statement and matching payments"),
    goal: L(
      "A netbankból letöltött kivonat feltöltése, hogy az InvoHub megmutassa, melyik számlára jött fizetés.",
      "Upload a statement from your online bank so InvoHub shows which invoice a payment belongs to.",
    ),
    audience: L("Aki átutalással kap fizetést.", "Someone paid by bank transfer."),
    prerequisites: [L("camt.053 vagy CSV kivonat.", "A camt.053 or CSV statement.")],
    duration: "3:30",
    chapters: [
      ch("0:00", "Bevezető", "Introduction"),
      ch("0:20", "Kivonat letöltése a netbankból", "Downloading the statement"),
      ch("0:55", "Feltöltés", "Uploading"),
      ch("1:30", "Az összegzés értelmezése", "Reading the summary"),
      ch("2:10", "Párosításra váró tételek", "Items awaiting matching"),
      ch("3:00", "Automatikus párosítás visszavonása", "Undoing an automatic match"),
    ],
    transcript: [
      cue("0:00", "Nem kell egyesével fizetettnek jelölnöd a számláidat."),
      cue("0:20", "Csak fájlt kérünk, banki jelszót soha."),
      cue("0:55", "Feltöltés és összegzés."),
      cue("2:10", "Az ellenőrzési sor: jelöltek, jóváhagyás, elutasítás."),
      cue("3:00", "Visszavonás."),
    ],
    steps: steps(
      ["Töltsd le a kivonatot a netbankodból.", "Download the statement from your online bank."],
      ["Töltsd fel az InvoHubba.", "Upload it to InvoHub."],
      ["Nézd át az összegzést.", "Review the summary."],
      ["Hagyd jóvá vagy javítsd a párosításra váró tételeket.", "Approve or correct the items awaiting matching."],
      ["Szükség esetén vond vissza a párosítást.", "Undo a match if needed."],
    ),
    related: [],
    keywords: ["bank", "banki kivonat", "kivonat", "camt.053", "CSV", "párosítás", "parositas", "befizetés", "utalás", "OTP", "Revolut", "Wise"],
    appRoute: "/dashboard",
    status: "coming_soon",
  }),

  defineVideo({
    id: "hv-18",
    slug: "ai-asszisztens",
    order: 18,
    topic: "getting-started",
    topicOrder: 4,
    title: L("Az AI asszisztens használata", "Using the AI assistant"),
    goal: L("Kérdezni és bizonylatot előkészíttetni az asszisztenssel.", "Ask questions and have documents prepared by the assistant."),
    audience: L("Minden felhasználó.", "Every user."),
    prerequisites: [L("Nincs.", "None.")],
    duration: "2:30",
    chapters: [
      ch("0:00", "Bevezető", "Introduction"),
      ch("0:20", "Kérdés feltevése", "Asking a question"),
      ch("0:55", "Számla előkészítése szöveges kéréssel", "Preparing an invoice from a text request"),
      ch("1:35", "Megerősítés: semmi nem megy ki jóváhagyás nélkül", "Confirmation: nothing goes out unapproved"),
      ch("2:05", "Mentett beszélgetések", "Saved conversations"),
    ],
    transcript: [
      cue("0:00", "Hol találod az asszisztenst a felső sávban."),
      cue("0:20", "Kérdés és GYIK-alapú válasz."),
      cue("0:55", "Számla előkészítése szöveges kéréssel, előnézeti kártyával."),
      cue("1:35", "A megerősítő lépés hangsúlyozása."),
      cue("2:05", "Korábbi beszélgetések."),
    ],
    steps: steps(
      ["Nyisd meg az asszisztenst.", "Open the assistant."],
      ["Írd le, mit szeretnél.", "Describe what you want."],
      ["Ellenőrizd az előnézetet.", "Check the preview."],
      ["Hagyd jóvá vagy módosítsd.", "Approve or change it."],
      ["Keresd vissza a korábbi beszélgetést.", "Find an earlier conversation."],
    ),
    related: [],
    keywords: ["asszisztens", "AI", "mesterséges intelligencia", "chat", "csevegés", "kérdés", "segítség", "assistant"],
    appRoute: "/dashboard",
    status: "coming_soon",
  }),

  defineVideo({
    id: "hv-19",
    slug: "webshop-bovitmeny-beallitasa",
    order: 19,
    topic: "data-team",
    topicOrder: 4,
    title: L("Webshop-bővítmény (WooCommerce) beállítása", "Setting up the webshop plugin (WooCommerce)"),
    goal: L(
      "A webshop összekötése az InvoHubbal, hogy a rendelésekből számla készüljön.",
      "Connect your webshop to InvoHub so orders become invoices.",
    ),
    audience: L("WooCommerce-webshopot üzemeltető vállalkozó.", "A business running a WooCommerce shop."),
    prerequisites: [L("WordPress admin hozzáférés; InvoHub API-kulcs.", "WordPress admin access; an InvoHub API key.")],
    duration: "4:00",
    chapters: [
      ch("0:00", "Bevezető", "Introduction"),
      ch("0:25", "A bővítmény telepítése WordPressben", "Installing the plugin in WordPress"),
      ch("1:10", "API-kulcs létrehozása és beillesztése", "Creating and pasting the API key"),
      ch("2:00", "Számlázási szabályok", "Invoicing rules"),
      ch("2:50", "Próbarendelés", "A test order"),
      ch("3:25", "Ellenőrizendő számlák az InvoHubban", "Invoices to review in InvoHub"),
    ],
    transcript: [
      cue("0:00", "Mit csinál a bővítmény."),
      cue("0:25", "Telepítés és aktiválás."),
      cue("1:10", "Kulcspár generálása az InvoHubban, beillesztés a WP-adminban, kapcsolat tesztelése."),
      cue("2:00", "Mikor készüljön számla."),
      cue("2:50", "Próbarendelés."),
      cue("3:25", "A webshopból érkezett, ellenőrizendő számlák listája."),
    ],
    steps: steps(
      ["Telepítsd és aktiváld a bővítményt.", "Install and activate the plugin."],
      ["Generálj API-kulcsot az InvoHubban.", "Generate an API key in InvoHub."],
      ["Illeszd be a kulcsot a bővítmény beállításaiba, és teszteld a kapcsolatot.", "Paste the key into the plugin settings and test the connection."],
      ["Állítsd be, mikor készüljön számla.", "Set when an invoice should be created."],
      ["Adj le egy próbarendelést.", "Place a test order."],
      ["Ellenőrizd a számlát az InvoHubban.", "Check the invoice in InvoHub."],
    ),
    related: [],
    keywords: ["bővítmény", "bovitmeny", "plugin", "WooCommerce", "WordPress", "webshop", "webáruház", "rendelés", "automatikus számlázás", "integráció"],
    appRoute: "/dashboard",
    status: "coming_soon",
  }),
];
