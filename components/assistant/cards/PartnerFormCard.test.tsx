import TestRenderer, { act } from "react-test-renderer";
import { PartnerFormCard } from "@/components/assistant/cards/PartnerFormCard";
import { KeptStateProvider, type KeptStore } from "@/components/assistant/KeptState";
import type { PartnerFormCardData, PartnerFormValues } from "@/lib/assistant/cards";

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

const card = (over: Partial<PartnerFormCardData> = {}): PartnerFormCardData => ({
  type: "form",
  kind: "partner",
  formId: "pf-1",
  values: { clientType: "private", name: "Nagy Péter", country: "HU" },
  missing: ["zipCode", "city", "address"],
  ...over,
});
const base = { card: card(), mode: "live" as const, onSubmit: jest.fn() };

beforeEach(() => jest.clearAllMocks());

describe("PartnerFormCard", () => {
  it("keeps typed values, a cancel and shown errors across a remount (dock toggle)", () => {
    const store: KeptStore = new Map();
    const wrap = (el: React.ReactElement) => <KeptStateProvider store={store}>{el}</KeptStateProvider>;
    const r1 = render(wrap(<PartnerFormCard {...base} keepPrefix="chat:c1:form:pf-1" />));
    type(r1, "assistant-partner-form-city", "Budapest");
    press(r1, "assistant-partner-form-submit");
    act(() => r1.unmount());
    mounted.splice(mounted.indexOf(r1), 1);
    const r2 = render(wrap(<PartnerFormCard {...base} keepPrefix="chat:c1:form:pf-1" />));
    expect(byId(r2, "assistant-partner-form-city")[0].props.value).toBe("Budapest");
    expect(has(r2, "assistant-form-error-zipCode")).toBe(true);
    press(r2, "assistant-partner-form-cancel");
    act(() => r2.unmount());
    mounted.splice(mounted.indexOf(r2), 1);
    const r3 = render(wrap(<PartnerFormCard {...base} keepPrefix="chat:c1:form:pf-1" />));
    expect(has(r3, "assistant-partner-form-superseded")).toBe(true);
  });

  it("live: prefilled with the server values; a private person shows the address fields and e-mail", () => {
    const r = render(<PartnerFormCard {...base} />);
    expect(has(r, "assistant-partner-form-card")).toBe(true);
    expect(byId(r, "assistant-partner-form-name")[0].props.value).toBe("Nagy Péter");
    for (const f of ["zipCode", "city", "address", "email"]) expect(has(r, `assistant-partner-form-${f}`)).toBe(true);
    expect(has(r, "assistant-partner-form-taxNumber")).toBe(false);
  });

  it("an incomplete submit shows the shared error lines, focuses the first field and does not call onSubmit", () => {
    const r = render(<PartnerFormCard {...base} />);
    press(r, "assistant-partner-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
    expect(has(r, "assistant-form-error-zipCode")).toBe(true);
    expect(has(r, "assistant-form-error-address")).toBe(true);
    expect(has(r, "assistant-partner-form-alert")).toBe(true);
    expect(require("@/lib/ui/focus-element").focusElement).toHaveBeenCalled();
  });

  it("a complete form submits the typed values, trimmed, including the optional e-mail", () => {
    const r = render(<PartnerFormCard {...base} />);
    type(r, "assistant-partner-form-zipCode", "1011");
    type(r, "assistant-partner-form-city", "Budapest");
    type(r, "assistant-partner-form-address", "Fő u. 1");
    type(r, "assistant-partner-form-email", "p@x.hu");
    press(r, "assistant-partner-form-submit");
    expect(base.onSubmit).toHaveBeenCalledWith({ clientType: "private", name: "Nagy Péter", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU", email: "p@x.hu" });
  });

  it("an invalid e-mail blocks the submit; a blank one is fine", () => {
    const r = render(<PartnerFormCard {...base} card={card({ values: { clientType: "company", name: "Új Kft.", taxNumber: "12345678-1-42", country: "HU" }, missing: [] })} />);
    type(r, "assistant-partner-form-email", "nem-email");
    press(r, "assistant-partner-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
    expect(has(r, "assistant-form-error-email")).toBe(true);
    type(r, "assistant-partner-form-email", "");
    press(r, "assistant-partner-form-submit");
    expect(base.onSubmit).toHaveBeenCalledTimes(1);
    expect(base.onSubmit.mock.calls[0][0].email).toBeUndefined();
  });

  it("switching to a company shows the tax number field instead of the address", () => {
    const r = render(<PartnerFormCard {...base} />);
    press(r, "assistant-partner-form-type-company");
    expect(has(r, "assistant-partner-form-taxNumber")).toBe(true);
    expect(has(r, "assistant-partner-form-address")).toBe(false);
  });

  it("busy locks the fields and the button", () => {
    const r = render(<PartnerFormCard {...base} busy />);
    expect(byId(r, "assistant-partner-form-name")[0].props.editable).toBe(false);
    press(r, "assistant-partner-form-submit");
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it("shows server errors under the same fields until the user edits", () => {
    const r = render(<PartnerFormCard {...base} serverErrors={[{ path: "taxNumber", code: "invalid" }, { path: "", code: "rejected" }]} card={card({ values: { clientType: "company", name: "Új Kft.", country: "HU" } })} />);
    expect(has(r, "assistant-form-error-taxNumber")).toBe(true);
    type(r, "assistant-partner-form-taxNumber", "12345678-1-42");
    expect(has(r, "assistant-form-error-taxNumber")).toBe(false);
  });

  it("a bad country shows its error under the country field, for a company and a private person", () => {
    const r = render(<PartnerFormCard {...base} card={card({ values: { clientType: "company", name: "Új Kft.", country: "HU" } })} />);
    type(r, "assistant-partner-form-country", "1");
    press(r, "assistant-partner-form-submit");
    expect(has(r, "assistant-form-error-country")).toBe(true);
    expect(base.onSubmit).not.toHaveBeenCalled();
    const p = render(<PartnerFormCard {...base} serverErrors={[{ path: "country", code: "invalid" }]} />);
    expect(has(p, "assistant-partner-form-country")).toBe(true);
    expect(has(p, "assistant-form-error-country")).toBe(true);
  });

  it("a 'forbidden' server error shows the no-permission message, not 'try again'", () => {
    const r = render(<PartnerFormCard {...base} serverErrors={[{ path: "", code: "forbidden" }]} />);
    expect(text(r)).toContain("assistant.form.errors.forbidden");
    expect(text(r)).not.toContain("assistant.form.partnerFailed");
    const other = render(<PartnerFormCard {...base} serverErrors={[{ path: "", code: "rejected" }]} />);
    expect(text(other)).toContain("assistant.form.partnerFailed");
  });

  it("answered: a read-only summary with the name; superseded and cancelled: a collapsed line", () => {
    const answered = render(<PartnerFormCard {...base} mode="answered" submittedValues={{ clientType: "private", name: "Kiss Anna" } as PartnerFormValues} />);
    expect(has(answered, "assistant-partner-form-summary")).toBe(true);
    expect(text(answered)).toContain("Kiss Anna");
    expect(has(answered, "assistant-partner-form-submit")).toBe(false);
    const old = render(<PartnerFormCard {...base} mode="superseded" />);
    expect(has(old, "assistant-partner-form-superseded")).toBe(true);
    const live = render(<PartnerFormCard {...base} />);
    press(live, "assistant-partner-form-cancel");
    expect(has(live, "assistant-partner-form-superseded")).toBe(true);
  });
});
