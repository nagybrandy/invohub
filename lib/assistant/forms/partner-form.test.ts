import { buildPartnerForm, PARTNER_EMAIL_PATTERN, strictParsePartnerFormValues, validatePartnerForm } from "@/lib/assistant/forms/partner-form";
import type { PartnerFormValues } from "@/lib/assistant/cards";

const company: PartnerFormValues = { clientType: "company", name: "Új Kft.", taxNumber: "12345678-1-42", country: "HU" };
const person: PartnerFormValues = { clientType: "private", name: "Nagy Péter", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU" };
const paths = (v: PartnerFormValues) => validatePartnerForm(v).map((e) => `${e.path}:${e.code}`);

describe("validatePartnerForm", () => {
  it("accepts a complete company and a complete private person", () => {
    expect(validatePartnerForm(company)).toEqual([]);
    expect(validatePartnerForm(person)).toEqual([]);
  });

  it("uses the invoice form's new-buyer rules with unprefixed paths", () => {
    expect(paths({ clientType: "company", name: "X" })).toEqual(["name:required", "taxNumber:required"]);
    expect(paths({ ...company, taxNumber: "123" })).toEqual(["taxNumber:invalid"]);
    expect(paths({ clientType: "private", name: "Nagy Péter" })).toEqual(["zipCode:required", "city:required", "address:required"]);
    expect(paths({ clientType: "company", name: "Acme GmbH", country: "DE" })).toEqual(["euVatNumber:required"]);
    expect(paths({ clientType: "company", name: "Acme GmbH", country: "DE", euVatNumber: "DE123456789" })).toEqual([]);
    expect(paths({ ...company, name: "x".repeat(101) })).toEqual(["name:tooLong"]);
  });

  it("validates the optional e-mail", () => {
    expect(paths({ ...company, email: "" })).toEqual([]);
    expect(paths({ ...company, email: "info@uj.hu" })).toEqual([]);
    expect(paths({ ...company, email: "nem-email" })).toEqual(["email:invalid"]);
    expect(paths({ ...company, email: "a@b.hu, c@d.hu" })).toEqual(["email:invalid"]);
    expect(PARTNER_EMAIL_PATTERN.test("a@b.hu")).toBe(true);
  });
});

describe("strictParsePartnerFormValues", () => {
  it("accepts known keys and refuses unknown keys, wrong types and bad client types", () => {
    expect(strictParsePartnerFormValues({ ...company, email: "a@b.hu" })).toEqual({ ok: true, value: { ...company, email: "a@b.hu" } });
    expect(strictParsePartnerFormValues({ ...company, userId: "x" })).toEqual({ ok: false });
    expect(strictParsePartnerFormValues({ ...company, clientType: "other" })).toEqual({ ok: false });
    expect(strictParsePartnerFormValues({ ...company, name: 5 })).toEqual({ ok: false });
    expect(strictParsePartnerFormValues({ ...company, country: "hungary" })).toEqual({ ok: false });
    expect(strictParsePartnerFormValues(null)).toEqual({ ok: false });
    expect(strictParsePartnerFormValues([])).toEqual({ ok: false });
  });
});

describe("buildPartnerForm", () => {
  it("prefills from the tool input and marks what is missing", () => {
    const card = buildPartnerForm({ name: " Nagy Péter ", email: "p@x.hu" });
    expect(card).toMatchObject({ type: "form", kind: "partner", values: { clientType: "private", name: "Nagy Péter", country: "HU", email: "p@x.hu" } });
    expect(card.formId).toBeTruthy();
    expect(card.missing).toEqual(["zipCode", "city", "address"]);
  });

  it("an explicit party type wins; a tax number or company name means company", () => {
    expect(buildPartnerForm({ name: "Nagy Péter", partyType: "company" }).values.clientType).toBe("company");
    expect(buildPartnerForm({ name: "Új Kft." }).values.clientType).toBe("company");
    expect(buildPartnerForm({ name: "Valaki", taxNumber: "12345678-1-42" }).values.clientType).toBe("company");
    expect(buildPartnerForm({ name: "Nagy Péter", partyType: "private_person" }).values.clientType).toBe("private");
    expect(buildPartnerForm({ name: "Új Kft." }).missing).toEqual(["taxNumber"]);
  });
});
