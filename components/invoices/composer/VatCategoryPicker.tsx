// components/invoices/composer/VatCategoryPicker.tsx
// The ÁFA cell of a line item: ONE select (redesign 2026-11, tokens.md §6.18)
// instead of the category pills + rate pills + "Speciális adózás" expander of
// INV-7. The list offers the taxed rates (27 / 18 / 5 / 0 %) first, then the
// special categories (AAM, TAM, ...) by their full NAV names; the closed field
// stays short ("27%", "AAM"). Which treatments are offered follows
// lib/invoices/vat-choices.ts ([NEEDS SIGN-OFF: tax]): never AAM here (an AAM
// seller's editor has no picker), fordított adózás only for a buyer with a tax
// number, and TAM once per exempt activity with its Áfa tv. reference.
import * as React from "react";
import { ItemSelect } from "@/components/invoices/composer/ItemSelect";
import { parseVatSelectValue, vatSelectValue } from "@/components/invoices/composer/composer-view";
import { VAT_RATES } from "@/lib/invoices/vat";
import {
  allowedVatCategories,
  isTamActivityId,
  TAM_ACTIVITIES,
  tamActivityFromReason,
  tamExemptionReason,
} from "@/lib/invoices/vat-choices";
import type { VatCategory, VatRate } from "@/lib/invoices/types";

/** Taxed rates, highest first, as they read in an invoice dropdown. */
const RATE_OPTIONS_DESC: VatRate[] = [...VAT_RATES].sort((a, b) => b - a);

export type VatPickerChange = { category: VatCategory; rate: VatRate; vatExemptionReason: string | undefined };

export function VatCategoryPicker({
  category,
  rate,
  exemptionReason,
  buyerHasTaxNumber = true,
  onChange,
  t,
  testID,
  className,
}: {
  category: VatCategory;
  rate: VatRate;
  /** The line's stored reason: tells which TAM activity is selected. */
  exemptionReason?: string;
  /** Buyer has a tax number / EU VAT number: only then is fordított adózás offered. */
  buyerHasTaxNumber?: boolean;
  onChange: (next: VatPickerChange) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
  testID?: string;
  className?: string;
}) {
  const tamActivity = category === "TAM" ? tamActivityFromReason(exemptionReason) : undefined;
  const current = category === "TAM" && tamActivity ? `TAM:${tamActivity}` : vatSelectValue(category, rate);

  const options = React.useMemo(() => {
    const allowed = allowedVatCategories({ sellerVatExempt: false, buyerHasTaxNumber });
    const list: { value: string; label: string }[] = RATE_OPTIONS_DESC.map((r) => ({
      value: vatSelectValue("normal", r),
      label: `${r}%`,
    }));
    for (const c of allowed) {
      if (c === "normal") continue;
      if (c === "TAM") {
        for (const a of TAM_ACTIVITIES) list.push({ value: `TAM:${a.id}`, label: t(`invoices.vat.tamActivity.${a.id}`) });
      } else {
        list.push({ value: c, label: t(`invoices.vat.category.${c}`) });
      }
    }
    // A treatment that is no longer offered (older line, buyer changed) stays visible until changed.
    if (!list.some((o) => o.value === current)) {
      list.push({ value: current, label: t(`invoices.vat.category.${category}`) });
    }
    return list;
  }, [t, buyerHasTaxNumber, current, category]);

  const display = category === "normal" ? `${rate}%` : category;

  return (
    <ItemSelect
      value={current}
      display={display}
      options={options}
      accessibilityLabel={t("invoices.vat.categoryLabel")}
      testID={testID}
      className={className}
      onChange={(value) => {
        if (value === current) return;
        if (value.startsWith("TAM:")) {
          const id = value.slice(4);
          if (isTamActivityId(id)) onChange({ category: "TAM", rate: 0, vatExemptionReason: tamExemptionReason(id) });
          return;
        }
        const next = parseVatSelectValue(value);
        if (next.category === "normal") {
          onChange({ category: "normal", rate: (next.rate ?? 27) as VatRate, vatExemptionReason: undefined });
        } else {
          onChange({ category: next.category as VatCategory, rate: 0, vatExemptionReason: undefined });
        }
      }}
    />
  );
}
