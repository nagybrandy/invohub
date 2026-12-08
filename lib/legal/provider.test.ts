// lib/legal/provider.test.ts
import {
  PROVIDER,
  missingProviderFields,
  providerValue,
  type ProviderDetails,
} from "@/lib/legal/provider";

const complete: ProviderDetails = {
  companyName: "Példa Kft.",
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
  privacyEmail: "info@example.hu",
  complaintResponseDays: 15,
  dpo: "none",
  effectiveDate: "2027. január 1.",
};

describe("legal provider details", () => {
  it("never ships invented company data: unknown fields stay null", () => {
    // Filled in only from the owner's answers. Until then the pages stay drafts.
    expect(PROVIDER.taxNumber === null || /^\d{8}-\d-\d{2}$/.test(PROVIDER.taxNumber)).toBe(true);
    expect(
      PROVIDER.companyRegistrationNumber === null ||
        /^\d{2}-\d{2}-\d{6}$/.test(PROVIDER.companyRegistrationNumber),
    ).toBe(true);
  });

  it("lists every required field that is still missing", () => {
    expect(missingProviderFields(complete)).toEqual([]);
    expect(missingProviderFields({ ...complete, taxNumber: null, email: null })).toEqual([
      "taxNumber",
      "email",
    ]);
  });

  it("treats optional fields (EU VAT number, phone, postal address) as not required", () => {
    expect(missingProviderFields({ ...complete, euVatNumber: null, phone: null, postalAddress: null })).toEqual([]);
  });

  it("treats an unset DPO answer and an unset effective date as missing", () => {
    expect(missingProviderFields({ ...complete, dpo: null, effectiveDate: null })).toEqual([
      "dpo",
      "effectiveDate",
    ]);
  });

  it("renders a missing value as a visible placeholder", () => {
    expect(providerValue(null)).toBe("[KITÖLTENDŐ]");
    expect(providerValue("Példa Kft.")).toBe("Példa Kft.");
  });
});

describe("current provider record", () => {
  it("is DigitalConto Kft. and only the effective date is still missing", () => {
    expect(PROVIDER.shortName).toBe("DigitalConto Kft.");
    expect(missingProviderFields(PROVIDER)).toEqual(["effectiveDate"]);
  });
});
