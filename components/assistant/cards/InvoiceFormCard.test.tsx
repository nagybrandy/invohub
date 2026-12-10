import TestRenderer, { act } from "react-test-renderer";
import { InvoiceFormCard } from "@/components/assistant/cards/InvoiceFormCard";
import { invoiceFormContext } from "@/lib/assistant/forms/invoice-form";
import type { FormCardData, InvoiceFormValues } from "@/lib/assistant/cards";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key) }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: jest.fn() }));
for (const m of ["box", "hstack", "text", "pressable", "vstack", "button", "heading"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const has = (r: TestRenderer.ReactTestRenderer, id: string) => byId(r, id).length > 0;
const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
const type = (r: TestRenderer.ReactTestRenderer, id: string, v: string) => act(() => byId(r, id)[0].props.onChangeText(v));
const press = (r: TestRenderer.ReactTestRenderer, id: string) => act(() => byId(r, id)[0].props.onPress());
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

const filled: InvoiceFormValues = {
  partner: { mode: "saved", clientId: "c1", name: "Nagy Bendegúz", detail: "Gödöllő" },
  lineItems: [{ description: "Könyvelés", quantity: 2, unit: "óra", unitPrice: 15000, vat: "27" }],
  issueDate: "2026-12-07",
  dueDate: "2026-12-15",
  paymentMethod: "transfer",
  currency: "HUF",
};
const card = (over: Partial<FormCardData> = {}): FormCardData => ({
  type: "form", kind: "invoiceDraft", formId: "f1", mode: "create", documentType: "invoice",
  values: filled, missing: [], options: invoiceFormContext({}), dueDateSource: "account", ...over,
});
const base = { mode: "live" as const, onSubmit: jest.fn(), onOpenSettings: jest.fn() };
beforeEach(() => jest.clearAllMocks());

describe("InvoiceFormCard: prefill and submit", () => {
  it("shows the prefilled values and submits them as typed numbers", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    expect(byId(r, "assistant-form-line-0-description")[0].props.value).toBe("Könyvelés");
    expect(byId(r, "assistant-form-line-0-quantity")[0].props.value).toBe("2");
    expect(byId(r, "assistant-form-dueDate")[0].props.value).toBe("2026-12-15");
    press(r, "assistant-form-submit");
    expect(base.onSubmit).toHaveBeenCalledWith(filled);
  });

  it("accepts '15 000' and '1,5' in number fields", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    type(r, "assistant-form-line-0-unitPrice", "15 000");
    type(r, "assistant-form-line-0-quantity", "1,5");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0].lineItems[0]).toMatchObject({ unitPrice: 15000, quantity: 1.5 });
  });

  it("adds and removes line rows (at least one stays)", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    expect(has(r, "assistant-form-remove-line-0")).toBe(false);
    press(r, "assistant-form-add-line");
    expect(has(r, "assistant-form-line-1-description")).toBe(true);
    type(r, "assistant-form-line-1-description", "Másik");
    press(r, "assistant-form-remove-line-0");
    expect(has(r, "assistant-form-line-1-description")).toBe(false);
    expect(byId(r, "assistant-form-line-0-description")[0].props.value).toBe("Másik");
  });

  it("picking a VAT option and payment method changes what is submitted", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    press(r, "assistant-form-line-0-vat-18");
    press(r, "assistant-form-method-cash");
    press(r, "assistant-form-currency-EUR");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0]).toMatchObject({ paymentMethod: "cash", currency: "EUR" });
    expect(base.onSubmit.mock.calls[0][0].lineItems[0].vat).toBe("18");
  });

  it("offers the VAT options of the context (no AAM for a VAT-registered company), or only AAM when locked", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    for (const c of ["27", "18", "5", "TAM", "FAD"]) expect(has(r, `assistant-form-line-0-vat-${c}`)).toBe(true);
    expect(has(r, "assistant-form-line-0-vat-AAM")).toBe(false);
    // No bare 0% line (VAT audit 2026-12-08 #4).
    expect(has(r, "assistant-form-line-0-vat-0")).toBe(false);
    const locked = render(<InvoiceFormCard card={card({ options: invoiceFormContext({ vatExempt: true }) })} {...base} />);
    expect(has(locked, "assistant-form-line-0-vat-27")).toBe(false);
    expect(has(locked, "assistant-form-line-0-vat-AAM")).toBe(true);
  });
});

describe("InvoiceFormCard: VAT choices that depend on the buyer and activity", () => {
  const person = { mode: "new" as const, clientType: "private" as const, name: "Kiss Anna", zipCode: "1111", city: "Budapest", address: "Fő u. 1", country: "HU" };

  it("hides reverse charge for a new private buyer and offers it once a company tax number is typed", () => {
    const r = render(<InvoiceFormCard card={card({ values: { ...filled, partner: person } })} {...base} />);
    expect(has(r, "assistant-form-line-0-vat-FAD")).toBe(false);
    press(r, "assistant-form-partner-type-company");
    type(r, "assistant-form-partner-taxNumber", "12345678-2-42");
    expect(has(r, "assistant-form-line-0-vat-FAD")).toBe(true);
  });

  it("asks for the TAM activity and submits it with the line", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    expect(has(r, "assistant-form-line-0-tam-education")).toBe(false);
    press(r, "assistant-form-line-0-vat-TAM");
    press(r, "assistant-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
    press(r, "assistant-form-line-0-tam-education");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0].lineItems[0]).toMatchObject({ vat: "TAM", tamActivity: "education" });
  });
});

describe("InvoiceFormCard: validation", () => {
  const empty = card({
    values: { ...filled, partner: { mode: "empty" }, lineItems: [{ description: "", quantity: null, unit: "db", unitPrice: null, vat: null }] },
    missing: ["partner", "lineItems"],
  });

  it("blocks submit, shows an alert row and inline messages with the shared codes", () => {
    const r = render(<InvoiceFormCard card={empty} {...base} />);
    press(r, "assistant-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
    expect(byId(r, "assistant-form-alert")[0].props.accessibilityRole).toBe("alert");
    expect(text(r)).toContain("assistant.form.errors.required");
    expect(has(r, "assistant-form-error-lineItems[0].description")).toBe(true);
    expect(has(r, "assistant-form-error-lineItems[0].vat")).toBe(true);
  });

  it("clears an error live once the field is fixed", () => {
    const r = render(<InvoiceFormCard card={empty} {...base} />);
    press(r, "assistant-form-submit");
    type(r, "assistant-form-line-0-description", "Díj");
    expect(has(r, "assistant-form-error-lineItems[0].description")).toBe(false);
    expect(has(r, "assistant-form-error-lineItems[0].quantity")).toBe(true);
  });

  it("flags text that is not a number", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    type(r, "assistant-form-line-0-unitPrice", "abc");
    press(r, "assistant-form-submit");
    expect(has(r, "assistant-form-error-lineItems[0].unitPrice")).toBe(true);
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it("shows server errors (422) under the same fields", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} serverErrors={[{ path: "dueDate", code: "beforeIssue" }]} />);
    expect(has(r, "assistant-form-error-dueDate")).toBe(true);
    expect(has(r, "assistant-form-alert")).toBe(true);
  });
});

describe("InvoiceFormCard: buyer", () => {
  const newBuyer = card({
    values: { ...filled, partner: { mode: "new", clientType: "private", name: "Nagy Bendegúz" } },
    missing: ["partner.zipCode", "partner.city", "partner.address"],
  });

  it("a new private buyer shows address fields and no tax number field", () => {
    const r = render(<InvoiceFormCard card={newBuyer} {...base} />);
    expect(has(r, "assistant-form-partner-zipCode")).toBe(true);
    expect(has(r, "assistant-form-partner-taxNumber")).toBe(false);
    type(r, "assistant-form-partner-zipCode", "2100");
    type(r, "assistant-form-partner-city", "Gödöllő");
    type(r, "assistant-form-partner-address", "Szent János u. 14");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0].partner).toMatchObject({ mode: "new", clientType: "private", zipCode: "2100" });
  });

  it("switching to company swaps the address fields for the tax number", () => {
    const r = render(<InvoiceFormCard card={newBuyer} {...base} />);
    press(r, "assistant-form-partner-type-company");
    expect(has(r, "assistant-form-partner-taxNumber")).toBe(true);
    press(r, "assistant-form-submit");
    expect(has(r, "assistant-form-error-partner.taxNumber")).toBe(true);
  });

  it("candidates are radio rows; picking one makes it the saved partner", () => {
    const r = render(
      <InvoiceFormCard card={card({ values: { ...filled, partner: { mode: "candidates", options: [{ id: "n1", label: "Nagy Péter" }, { id: "n2", label: "Nagy Bt." }] } } })} {...base} />,
    );
    press(r, "assistant-form-partner-option-n2");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0].partner).toMatchObject({ mode: "saved", clientId: "n2", name: "Nagy Bt." });
  });

  it("'change' on a saved partner opens the new-buyer block", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    press(r, "assistant-form-partner-change");
    expect(has(r, "assistant-form-partner-name")).toBe(true);
  });
});

describe("InvoiceFormCard: due date hint", () => {
  it("the 8-day fallback shows the hint with a Settings link", () => {
    const r = render(<InvoiceFormCard card={card({ dueDateSource: "fallback" })} {...base} />);
    expect(has(r, "assistant-form-fallback-hint")).toBe(true);
    press(r, "assistant-form-settings-link");
    expect(base.onOpenSettings).toHaveBeenCalled();
  });
  it("no hint when the account or the user set the term", () => {
    expect(has(render(<InvoiceFormCard card={card({ dueDateSource: "account" })} {...base} />), "assistant-form-fallback-hint")).toBe(false);
  });
});

describe("InvoiceFormCard: states", () => {
  it("busy disables the button and the inputs, and a second press sends nothing", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} busy />);
    expect(byId(r, "assistant-form-submit")[0].props.disabled ?? byId(r, "assistant-form-submit")[0].props.isDisabled).toBeTruthy();
    expect(byId(r, "assistant-form-line-0-description")[0].props.editable).toBe(false);
    press(r, "assistant-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it("answered shows the read-only summary of what was submitted, with no inputs", () => {
    const r = render(<InvoiceFormCard card={card()} mode="answered" submittedValues={filled} onSubmit={jest.fn()} />);
    expect(has(r, "assistant-form-summary")).toBe(true);
    expect(text(r)).toContain("Nagy Bendegúz");
    expect(has(r, "assistant-form-submit")).toBe(false);
    expect(has(r, "assistant-form-line-0-description")).toBe(false);
  });

  it("superseded (an older unanswered form) collapses to a muted row", () => {
    const r = render(<InvoiceFormCard card={card()} mode="superseded" onSubmit={jest.fn()} />);
    expect(has(r, "assistant-form-superseded")).toBe(true);
    expect(text(r)).toContain("assistant.form.notSent");
    expect(has(r, "assistant-form-submit")).toBe(false);
  });

  it("'cancel' collapses the card locally and sends nothing", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} />);
    press(r, "assistant-form-cancel");
    expect(has(r, "assistant-form-superseded")).toBe(true);
    expect(base.onSubmit).not.toHaveBeenCalled();
  });
});

describe("InvoiceFormCard: focus", () => {
  it("focuses the first invalid text field on a failed submit", () => {
    const { focusElement } = require("@/lib/ui/focus-element");
    const r = render(<InvoiceFormCard card={card({ values: { ...filled, lineItems: [{ ...filled.lineItems[0], description: "" }] } })} {...base} />);
    press(r, "assistant-form-submit");
    expect(focusElement).toHaveBeenCalled();
  });
});

describe("InvoiceFormCard: server errors on the draft, phone tap targets, foreign company", () => {
  it("shows an error line for a server error on the draft itself", () => {
    const r = render(<InvoiceFormCard card={card()} {...base} serverErrors={[{ path: "draft", code: "buyer_address_missing" }]} />);
    expect(has(r, "assistant-form-error-draft")).toBe(true);
    expect(text(r)).toContain("assistant.form.errors.buyer_address_missing");
  });

  it("small controls grow to 44 px on phones", () => {
    const two = card({ values: { ...filled, lineItems: [filled.lineItems[0], filled.lineItems[0]] }, dueDateSource: "fallback" });
    const r = render(<InvoiceFormCard card={two} {...base} />);
    for (const id of ["assistant-form-partner-change", "assistant-form-remove-line-0", "assistant-form-settings-link"]) {
      expect(byId(r, id)[0].props.className).toMatch(/phone:(min-h-\[44px\]|h-11)/);
    }
  });

  it("a company buyer has a country field; outside HU it asks for the EU VAT number instead of the tax number", () => {
    const co = card({ values: { ...filled, partner: { mode: "new", clientType: "company", name: "Muster GmbH", country: "DE" } } });
    const r = render(<InvoiceFormCard card={co} {...base} />);
    expect(has(r, "assistant-form-partner-euVatNumber")).toBe(true);
    expect(has(r, "assistant-form-partner-taxNumber")).toBe(false);
    type(r, "assistant-form-partner-country", "hu");
    expect(has(r, "assistant-form-partner-taxNumber")).toBe(true);
    type(r, "assistant-form-partner-country", "de");
    type(r, "assistant-form-partner-euVatNumber", "DE123456789");
    press(r, "assistant-form-submit");
    expect(base.onSubmit.mock.calls[0][0].partner).toMatchObject({ clientType: "company", country: "DE", euVatNumber: "DE123456789" });
  });
});
