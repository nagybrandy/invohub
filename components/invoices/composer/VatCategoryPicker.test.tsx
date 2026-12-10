// components/invoices/composer/VatCategoryPicker.test.tsx
// The ÁFA cell is ONE select (redesign 2026-11): taxed rates first, then the
// special categories by their full names; the closed field stays short.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { VatCategoryPicker } from "@/components/invoices/composer/VatCategoryPicker";
import { VAT_RATES } from "@/lib/invoices/vat";
import { TAM_ACTIVITIES, tamExemptionReason } from "@/lib/invoices/vat-choices";

type SelectProps = {
  value: string;
  display?: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  accessibilityLabel: string;
};
let lastSelect: SelectProps | null = null;
jest.mock("@/components/invoices/composer/ItemSelect", () => ({
  ItemSelect: (props: SelectProps) => {
    lastSelect = props;
    return null;
  },
}));

const t = (key: string) => key;

function render(props: Partial<React.ComponentProps<typeof VatCategoryPicker>> = {}) {
  const onChange = props.onChange ?? jest.fn();
  act(() => {
    TestRenderer.create(
      <VatCategoryPicker
        category={props.category ?? "normal"}
        rate={props.rate ?? 27}
        exemptionReason={props.exemptionReason}
        buyerHasTaxNumber={props.buyerHasTaxNumber ?? true}
        onChange={onChange}
        t={t}
      />
    );
  });
  return { select: lastSelect!, onChange };
}

describe("VatCategoryPicker", () => {
  beforeEach(() => {
    lastSelect = null;
  });

  it("offers the taxed rates, one TAM entry per activity, and the other special categories, never AAM", () => {
    const values = render().select.options.map((o) => o.value);
    for (const rate of VAT_RATES) expect(values).toContain(`normal:${rate}`);
    for (const a of TAM_ACTIVITIES) expect(values).toContain(`TAM:${a.id}`);
    for (const c of ["KBAET", "KBAUK", "FAD", "EUFAD37", "ATK"]) expect(values).toContain(c);
    expect(values).not.toContain("AAM");
    expect(values).not.toContain("TAM");
    // Retired AHK is never offered for a new choice (NAV has no such vatExemption case).
    expect(values).not.toContain("AHK");
    expect(values).toHaveLength(VAT_RATES.length + TAM_ACTIVITIES.length + 5);
  });

  it("hides reverse charge (FAD) when the buyer has no tax number", () => {
    const values = render({ buyerHasTaxNumber: false }).select.options.map((o) => o.value);
    expect(values).not.toContain("FAD");
  });

  it("keeps a current treatment that is no longer offered visible, so the field never goes blank", () => {
    expect(render({ category: "FAD", rate: 0, buyerHasTaxNumber: false }).select.options.map((o) => o.value)).toContain("FAD");
    expect(render({ category: "AAM", rate: 0 }).select.options.map((o) => o.value)).toContain("AAM");
    const legacyTam = render({ category: "TAM", rate: 0 }).select;
    expect(legacyTam.value).toBe("TAM");
    expect(legacyTam.options.map((o) => o.value)).toContain("TAM");
  });

  it("lists the rates first (highest to lowest), then the categories with their full names", () => {
    const { select } = render();
    expect(select.options.slice(0, 4).map((o) => o.label)).toEqual(["27%", "18%", "5%", "0%"]);
    expect(select.options.find((o) => o.value === "FAD")?.label).toBe("invoices.vat.category.FAD");
    expect(select.options.find((o) => o.value === "TAM:education")?.label).toBe("invoices.vat.tamActivity.education");
  });

  it("offers the retired AHK only while a stored line still carries it (so it displays), never otherwise", () => {
    expect(render().select.options.map((o) => o.value)).not.toContain("AHK");
    expect(render({ category: "AHK", rate: 0 }).select.options.map((o) => o.value)).toContain("AHK");
  });

  it("keeps the closed field short: the rate for a taxed line, the code for a special one", () => {
    expect(render({ category: "normal", rate: 18 }).select.display).toBe("18%");
    expect(render({ category: "TAM", rate: 0, exemptionReason: tamExemptionReason("sport") }).select.display).toBe("TAM");
  });

  it("selects the current treatment, including the TAM activity, and labels itself 'ÁFA kezelés'", () => {
    const taxed = render({ category: "normal", rate: 5 }).select;
    expect(taxed.value).toBe("normal:5");
    expect(taxed.accessibilityLabel).toBe("invoices.vat.categoryLabel");
    expect(render({ category: "TAM", rate: 0, exemptionReason: tamExemptionReason("sport") }).select.value).toBe("TAM:sport");
  });

  it("reports a rate pick as category normal with that rate and no exemption reason", () => {
    const { select, onChange } = render({ category: "TAM", rate: 0, exemptionReason: tamExemptionReason("sport") });
    act(() => select.onChange("normal:18"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ category: "normal", rate: 18, vatExemptionReason: undefined });
  });

  it("reports a TAM activity pick with its legal-reference reason", () => {
    const { select, onChange } = render();
    act(() => select.onChange("TAM:education"));
    expect(onChange).toHaveBeenCalledWith({ category: "TAM", rate: 0, vatExemptionReason: tamExemptionReason("education") });
  });

  it("reports another special category pick at 0% with the category's stock reason", () => {
    const { select, onChange } = render();
    act(() => select.onChange("FAD"));
    expect(onChange).toHaveBeenCalledWith({ category: "FAD", rate: 0, vatExemptionReason: undefined });
  });
});
