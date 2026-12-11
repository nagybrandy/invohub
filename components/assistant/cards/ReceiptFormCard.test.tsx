import TestRenderer, { act } from "react-test-renderer";
import { ReceiptFormCard } from "@/components/assistant/cards/ReceiptFormCard";
import { KeptStateProvider, type KeptStore } from "@/components/assistant/KeptState";
import type { ReceiptFormCardData, ReceiptFormValues } from "@/lib/assistant/cards";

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

const P = "assistant-receipt-form-";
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

const card = (over: Partial<ReceiptFormCardData> = {}): ReceiptFormCardData => ({
  type: "form",
  kind: "receipt",
  formId: "rf-1",
  values: { mode: "total", lineItems: [], totalAmount: null, paymentMethod: "cash", currency: "HUF" },
  missing: ["totalAmount"],
  options: { currencies: ["HUF", "EUR", "USD", "GBP"] },
  ...over,
});
const base = { card: card(), mode: "live" as const, onSubmit: jest.fn() };

beforeEach(() => jest.clearAllMocks());

describe("ReceiptFormCard", () => {
  it("keeps typed values, a cancel and shown errors across a remount (dock toggle)", () => {
    const store: KeptStore = new Map();
    const wrap = (el: React.ReactElement) => <KeptStateProvider store={store}>{el}</KeptStateProvider>;
    const remount = (prev: TestRenderer.ReactTestRenderer) => {
      act(() => prev.unmount());
      mounted.splice(mounted.indexOf(prev), 1);
      return render(wrap(<ReceiptFormCard {...base} keepPrefix="chat:c1:form:rf-1" />));
    };
    const r1 = render(wrap(<ReceiptFormCard {...base} keepPrefix="chat:c1:form:rf-1" />));
    type(r1, `${P}clientName`, "Nagy Péter");
    press(r1, `${P}method-card`);
    press(r1, `${P}submit`);
    const r2 = remount(r1);
    expect(byId(r2, `${P}clientName`)[0].props.value).toBe("Nagy Péter");
    expect(byId(r2, `${P}method-card`)[0].props.accessibilityState.selected).toBe(true);
    expect(has(r2, "assistant-form-error-totalAmount")).toBe(true);
    press(r2, `${P}cancel`);
    const r3 = remount(r2);
    expect(has(r3, `${P}superseded`)).toBe(true);
  });

  it("live: total mode by default with the gross field, payment methods, currencies and the optional buyer", () => {
    const r = render(<ReceiptFormCard {...base} />);
    expect(has(r, `${P}card`)).toBe(true);
    expect(has(r, `${P}total`)).toBe(true);
    expect(has(r, `${P}line-0-description`)).toBe(false);
    for (const m of ["transfer", "cash", "card", "other"]) expect(has(r, `${P}method-${m}`)).toBe(true);
    for (const c of ["HUF", "EUR", "USD", "GBP"]) expect(has(r, `${P}currency-${c}`)).toBe(true);
    expect(has(r, `${P}clientName`)).toBe(true);
    expect(byId(r, `${P}method-cash`)[0].props.accessibilityState.selected).toBe(true);
  });

  it("submits a total receipt: the typed gross amount, the chosen method and currency, the buyer", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    type(r, `${P}total`, "6 350,50");
    press(r, `${P}method-card`);
    press(r, `${P}currency-HUF`);
    type(r, `${P}clientName`, " Nagy Péter ");
    press(r, `${P}submit`);
    expect(onSubmit).toHaveBeenCalledWith({ mode: "total", lineItems: [], totalAmount: 6350.5, paymentMethod: "card", currency: "HUF", clientName: "Nagy Péter" });
  });

  it("a VAT-registered company's total: VAT rate chips, required, submitted with the total", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} card={card({ values: { mode: "total", lineItems: [], totalAmount: 5000, vatRate: null, paymentMethod: "cash", currency: "HUF" }, missing: ["vatRate"] })} />);
    expect(has(r, `${P}total-vat-27`)).toBe(true);
    press(r, `${P}submit`);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(has(r, "assistant-form-error-vatRate")).toBe(true);
    press(r, `${P}total-vat-18`);
    press(r, `${P}submit`);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mode: "total", totalAmount: 5000, vatRate: 18 }));
  });

  it("an AAM company's total has no VAT rate chips and sends no rate", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    expect(has(r, `${P}total-vat-27`)).toBe(false);
    type(r, `${P}total`, "100");
    press(r, `${P}submit`);
    expect(onSubmit.mock.calls[0][0].vatRate).toBeUndefined();
  });

  it("an empty or non-positive total is refused locally, with the shared error codes", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    press(r, `${P}submit`);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(byId(r, "assistant-form-error-totalAmount")[0].props.children).toContain("assistant.form.errors.required");
    type(r, `${P}total`, "0");
    expect(text(r)).toContain("assistant.form.errors.mustBePositive");
  });

  it("lines mode: rows with net price and a VAT rate chip from the tool's rates only; a live gross preview", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    press(r, `${P}mode-lines`);
    expect(has(r, `${P}total`)).toBe(false);
    for (const rate of [0, 5, 18, 27]) expect(has(r, `${P}line-0-vat-${rate}`)).toBe(true);
    for (const x of ["AAM", "TAM", "FAD", "20"]) expect(has(r, `${P}line-0-vat-${x}`)).toBe(false);
    expect(has(r, `${P}gross`)).toBe(false);
    type(r, `${P}line-0-description`, "Hajvágás");
    type(r, `${P}line-0-quantity`, "2");
    type(r, `${P}line-0-unitPrice`, "1000");
    press(r, `${P}line-0-vat-27`);
    expect(text(r)).toContain("assistant.form.receipt.grossPreview");
    expect(byId(r, `${P}gross`)[0].props.children).toContain("2");
    press(r, `${P}submit`);
    expect(onSubmit).toHaveBeenCalledWith({
      mode: "lines",
      lineItems: [{ description: "Hajvágás", quantity: 2, unit: "db", unitPrice: 1000, vatRate: 27 }],
      totalAmount: null,
      paymentMethod: "cash",
      currency: "HUF",
    });
  });

  it("a row never guesses a VAT rate: submit without one is refused and marked", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    press(r, `${P}mode-lines`);
    type(r, `${P}line-0-description`, "Hajvágás");
    type(r, `${P}line-0-unitPrice`, "1000");
    press(r, `${P}submit`);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(byId(r, "assistant-form-error-lineItems[0].vatRate")[0].props.children).toContain("assistant.form.errors.required");
  });

  it("rows can be added (copying the last VAT rate) and removed; at most 30", () => {
    const r = render(<ReceiptFormCard {...base} />);
    press(r, `${P}mode-lines`);
    expect(has(r, `${P}remove-line-0`)).toBe(false);
    press(r, `${P}line-0-vat-5`);
    press(r, `${P}add-line`);
    expect(has(r, `${P}line-1-description`)).toBe(true);
    expect(byId(r, `${P}line-1-vat-5`)[0].props.accessibilityState.selected).toBe(true);
    press(r, `${P}remove-line-0`);
    expect(has(r, `${P}line-1-description`)).toBe(false);
    for (let i = 0; i < 30; i++) if (has(r, `${P}add-line`)) press(r, `${P}add-line`);
    expect(has(r, `${P}add-line`)).toBe(false);
    expect(has(r, `${P}line-29-description`)).toBe(true);
    expect(has(r, `${P}line-30-description`)).toBe(false);
  });

  it("switching the mode back keeps what was typed; only the active mode is submitted", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} onSubmit={onSubmit} />);
    type(r, `${P}total`, "5000");
    press(r, `${P}mode-lines`);
    type(r, `${P}line-0-description`, "x");
    press(r, `${P}mode-total`);
    expect(byId(r, `${P}total`)[0].props.value).toBe("5000");
    press(r, `${P}submit`);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mode: "total", lineItems: [], totalAmount: 5000 }));
  });

  it("prefill: items open in lines mode; the model's buyer, method and currency are selected", () => {
    const values: ReceiptFormValues = { mode: "lines", lineItems: [{ description: "Kávé", quantity: 1, unit: "db", unitPrice: 500, vatRate: 27 }], totalAmount: null, paymentMethod: "card", currency: "EUR", clientName: "Acme" };
    const r = render(<ReceiptFormCard {...base} card={card({ values, missing: [] })} />);
    expect(byId(r, `${P}line-0-description`)[0].props.value).toBe("Kávé");
    expect(byId(r, `${P}line-0-vat-27`)[0].props.accessibilityState.selected).toBe(true);
    expect(byId(r, `${P}method-card`)[0].props.accessibilityState.selected).toBe(true);
    expect(byId(r, `${P}currency-EUR`)[0].props.accessibilityState.selected).toBe(true);
    expect(byId(r, `${P}clientName`)[0].props.value).toBe("Acme");
  });

  it("server errors show under the fields; a general one shows the receipt alert; editing clears them", () => {
    const r = render(<ReceiptFormCard {...base} serverErrors={[{ path: "", code: "rejected" }]} />);
    expect(byId(r, `${P}alert`)[0].props.children).toBe("assistant.form.receiptFailed");
    type(r, `${P}total`, "1");
    expect(has(r, `${P}alert`)).toBe(false);
    const r2 = render(<ReceiptFormCard {...base} serverErrors={[{ path: "totalAmount", code: "mustBePositive" }]} />);
    expect(text(r2)).toContain("assistant.form.errors.mustBePositive");
  });

  it("busy locks the inputs and the button", () => {
    const onSubmit = jest.fn();
    const r = render(<ReceiptFormCard {...base} busy onSubmit={onSubmit} />);
    expect(byId(r, `${P}total`)[0].props.editable).toBe(false);
    press(r, `${P}submit`);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(text(r)).toContain("assistant.form.submitting");
  });

  it("answered: a read-only summary with the gross; superseded and cancelled: a collapsed line", () => {
    const values: ReceiptFormValues = { mode: "total", lineItems: [], totalAmount: 6350, paymentMethod: "cash", currency: "HUF" };
    const a = render(<ReceiptFormCard {...base} mode="answered" submittedValues={values} />);
    expect(has(a, `${P}summary`)).toBe(true);
    expect(has(a, `${P}submit`)).toBe(false);
    expect(text(a)).toContain("6");
    const s = render(<ReceiptFormCard {...base} mode="superseded" />);
    expect(has(s, `${P}superseded`)).toBe(true);
    const c = render(<ReceiptFormCard {...base} />);
    press(c, `${P}cancel`);
    expect(has(c, `${P}superseded`)).toBe(true);
  });
});
