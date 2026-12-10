// lib/legal-content.test.ts
import { getLegalDocument, type LegalDocumentId } from "@/lib/legal-content";
import { PLACEHOLDER, type ProviderDetails } from "@/lib/legal/provider";
import { AUDIT_RETENTION_DAYS } from "@/lib/partners/audit";
import { INVOICE_RETENTION_YEARS } from "@/lib/account/retention";

jest.mock("@/db", () => ({ db: {} }));

const ids: LegalDocumentId[] = ["terms", "privacy", "cookies", "imprint"];

const complete: ProviderDetails = {
  companyName: "Példa Korlátolt Felelősségű Társaság",
  shortName: "Példa Kft.",
  registeredOffice: "1111 Budapest, Példa utca 1.",
  postalAddress: null,
  companyRegistrationNumber: "01-09-000000",
  registryCourt: "Fővárosi Törvényszék Cégbírósága",
  taxNumber: "00000000-2-41",
  euVatNumber: null,
  representative: "Példa Péter ügyvezető",
  email: "info@example.hu",
  phone: null,
  privacyEmail: "adatvedelem@example.hu",
  complaintResponseDays: 15,
  dpo: "none",
  effectiveDate: "2027. január 1.",
};

const text = (id: LegalDocumentId, lang = "hu", details?: ProviderDetails) => {
  const doc = getLegalDocument(id, lang, details);
  return [doc.title, doc.updated, ...doc.sections.flatMap((s) => [s.heading, s.body])].join("\n");
};

describe("legal documents", () => {
  it("stay drafts, with visible placeholders, while company details are missing", () => {
    const incomplete = { ...complete, taxNumber: null };
    for (const id of ["terms", "privacy", "imprint"] as const) {
      expect(getLegalDocument(id, "hu", incomplete).draft).toBe(true);
    }
    expect(text("imprint", "hu", incomplete)).toContain(PLACEHOLDER);
  });

  it("are final once every company detail is filled in: no placeholder, no draft wording", () => {
    for (const id of ids) {
      for (const lang of ["hu", "en"]) {
        const doc = getLegalDocument(id, lang, complete);
        expect(doc.draft).toBe(false);
        const all = text(id, lang, complete);
        expect(all).not.toContain(PLACEHOLDER);
        expect(all).not.toMatch(/JOGI TERVEZET|Tervezet –|LEGAL DRAFT|Draft –|ellenőrizendő/i);
      }
    }
  });

  it("imprint carries every Ekertv. 4. § detail and the hosting provider", () => {
    const imprint = text("imprint", "hu", complete);
    for (const value of [
      complete.companyName!,
      complete.registeredOffice!,
      complete.companyRegistrationNumber!,
      complete.registryCourt!,
      complete.taxNumber!,
      complete.representative!,
      complete.email!,
      "Vercel Inc.",
      "Covina",
    ]) {
      expect(imprint).toContain(value);
    }
  });

  it("ÁSZF covers the Ekertv. 5. § pre-contract information", () => {
    const terms = text("terms", "hu", complete);
    expect(terms).toMatch(/magyar nyelven/); // contract language
    expect(terms).toMatch(/nem minősül írásba foglalt szerződésnek|nem iktatja/); // contract storage
    expect(terms).toMatch(/adatbeviteli hib/); // correcting input errors
    expect(terms).toMatch(/magatartási kódex/); // codes of conduct
    expect(terms).toMatch(/Regisztráció/); // technical steps
  });

  it("ÁSZF limits the service to businesses and says the consumer withdrawal rules do not apply", () => {
    const terms = text("terms", "hu", complete);
    expect(terms).toMatch(/gazdasági tevékenység/);
    expect(terms).toMatch(/45\/2014\. \(II\. 26\.\) Korm\. rendelet/);
    expect(terms).toMatch(/fogyasztó/);
  });

  it("ÁSZF covers paid plans: price list by reference, renewal, cancellation, grace period, price change notice", () => {
    const terms = text("terms", "hu", complete);
    expect(terms).toMatch(/www\.invohub\.hu\/arak/);
    expect(terms).toMatch(/automatikusan/);
    expect(terms).toMatch(/lemondható/);
    expect(terms).toMatch(/7 napig/);
    expect(terms).toMatch(/30 nappal/);
    expect(terms).toMatch(/Stripe/);
    expect(terms).toMatch(/sztornó és a helyesbítő számla a keret elérése után is/);
    expect(terms).toMatch(/kifejezett előfizetése után/);
    // Prices live on the price list only, so the ÁSZF cannot drift from PLANS.
    expect(terms).not.toMatch(/\d[\d\s]*Ft/);
  });

  it("ÁSZF grace period matches the code", () => {
    const { PAYMENT_GRACE_DAYS } = jest.requireActual("@/lib/billing/entitlements");
    expect(text("terms", "hu", complete)).toContain(`${PAYMENT_GRACE_DAYS} napig`);
  });

  it("ÁSZF does not claim the service replaces an accountant or gives tax advice", () => {
    const terms = text("terms", "hu", complete);
    expect(terms).not.toMatch(/kiváltja a könyvelőt|könyvelő helyett/);
    expect(terms).toMatch(/nem minősül adó- vagy jogi tanácsadásnak/i);
  });

  it("privacy notice names every processor and the retention periods the code uses", () => {
    const privacy = text("privacy", "hu", complete);
    for (const name of ["Vercel", "Neon", "OpenAI", "Stripe", "NAV", "NAIH"]) {
      expect(privacy).toContain(name);
    }
    expect(privacy).toContain(`${AUDIT_RETENTION_DAYS} nap`);
    expect(privacy).toContain(`${INVOICE_RETENTION_YEARS} év`);
    expect(privacy).toContain(complete.privacyEmail!);
  });

  it("privacy notice covers product analytics: purpose, legal basis, 12-month retention, objection by e-mail", () => {
    const privacy = text("privacy", "hu", complete);
    expect(privacy).toContain("Használati statisztika");
    expect(privacy).toContain("jogos érdek");
    expect(privacy).toContain("12 hónap");
    expect(privacy).toMatch(/tiltakoz/);
    expect(privacy).toContain("Vercel Speed Insights");
    expect(privacy).not.toContain("A Szolgáltató analitikai vagy marketingkövetőt nem használ");
    const en = text("privacy", "en", complete);
    expect(en).toContain("12 months");
    expect(en).toMatch(/object/i);
  });

  it("cookie notice says analytics is first-party and cookieless, and no third-party tracker is used", () => {
    const hu = text("cookies", "hu", complete);
    expect(hu).toContain("süti nélkül");
    expect(hu).toContain("harmadik féltől származó");
    expect(hu).not.toContain("nem telepít analitikai vagy marketing követőt");
    const en = text("cookies", "en", complete);
    expect(en).toContain("without cookies");
    expect(en).not.toContain("installs no analytics or marketing trackers");
  });

  it("privacy notice covers the shared company directory: source, companies only, and how to ask for exclusion", () => {
    const privacy = text("privacy", "hu", complete);
    expect(privacy).toContain("közös cégadatbázis");
    expect(privacy).toMatch(/naponta/);
    expect(privacy).toMatch(/csak cégek/);
    expect(privacy).toMatch(/kizárás/);
    expect(privacy).toContain(complete.privacyEmail!);
    // No licensed provider is wired yet (C4): the notice must not claim one.
    expect(privacy).not.toMatch(/Opten|CompanyWall|Céginformáció|Bisnode/);
    const en = text("privacy", "en", complete);
    expect(en).toMatch(/companies only/);
    expect(en).toMatch(/exclu/i);
  });

  it("privacy notice names GLEIF as the name-search source and what goes there", () => {
    const hu = text("privacy", "hu", complete);
    expect(hu).toContain("GLEIF");
    expect(hu).toMatch(/Svájc/);
    expect(hu).toMatch(/keresett kifejezés/);
    const en = text("privacy", "en", complete);
    expect(en).toContain("GLEIF");
    expect(en).toMatch(/Switzerland/);
  });

  it("privacy notice states the DPO answer", () => {
    expect(text("privacy", "hu", complete)).toMatch(/nem jelölt ki adatvédelmi tisztviselőt/);
    expect(text("privacy", "hu", { ...complete, dpo: "Dr. Példa, dpo@example.hu" })).toContain("dpo@example.hu");
  });

  it("ÁSZF and privacy notice name the same provider and the same complaint deadline", () => {
    const terms = text("terms", "hu", complete);
    const privacy = text("privacy", "hu", complete);
    expect(terms).toContain(complete.companyName!);
    expect(privacy).toContain(complete.companyName!);
    expect(terms).toContain(`${complete.complaintResponseDays} nap`);
  });

  it("English versions say the Hungarian text prevails", () => {
    for (const id of ["terms", "privacy"] as const) {
      expect(text(id, "en", complete)).toMatch(/Hungarian version prevails/);
    }
  });
});
