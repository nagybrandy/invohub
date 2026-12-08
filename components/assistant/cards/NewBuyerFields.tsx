// The "new buyer / new partner" inputs shared by the invoice form card and the
// partner form card: type chips, name, then the company (tax / EU VAT number) or
// private person (address) fields. Text inputs and error lines come from the
// card, so focus, error styling and server errors work the same in both.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Chips } from "@/components/assistant/cards/FormChips";
import { VStack } from "@/components/ui/vstack";

export type NewBuyerValue = {
  clientType: "private" | "company";
  name: string;
  taxNumber?: string;
  euVatNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
};

export type FieldRenderer = (id: string, label: string, value: string, onChange: (v: string) => void, extra?: Record<string, unknown>) => React.ReactNode;

export function NewBuyerFields({ value, onChange, idPrefix, pathPrefix, disabled, field, errorLine }: {
  value: NewBuyerValue;
  onChange: (patch: Partial<NewBuyerValue>) => void;
  /** testID prefix of the fields, e.g. "assistant-form-partner-". */
  idPrefix: string;
  /** Prefix of the validation error paths, e.g. "partner." (none for the partner form). */
  pathPrefix: string;
  disabled: boolean;
  field: FieldRenderer;
  errorLine: (path: string) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const id = (name: string) => `${idPrefix}${name}`;
  const err = (name: string) => errorLine(`${pathPrefix}${name}`);
  return (
    <VStack className="gap-2">
      <Chips
        options={[
          { value: "private" as const, label: t("assistant.form.partner.private") },
          { value: "company" as const, label: t("assistant.form.partner.company") },
        ]}
        value={value.clientType}
        onChange={(v) => onChange({ clientType: v })}
        label={t("assistant.form.partner.newTitle")}
        testPrefix={id("type")}
        disabled={disabled}
      />
      {field(id("name"), t("assistant.form.partner.name"), value.name, (v) => onChange({ name: v }))}
      {err("name")}
      {field(id("country"), t("assistant.form.partner.country"), value.country ?? "HU", (v) => onChange({ country: v.toUpperCase().slice(0, 2) }), { autoCapitalize: "characters", maxLength: 2 })}
      {err("country")}
      {value.clientType === "company" ? (
        <>
          {(value.country ?? "HU").toUpperCase() === "HU" ? (
            <>
              {field(id("taxNumber"), t("assistant.form.partner.taxNumber"), value.taxNumber ?? "", (v) => onChange({ taxNumber: v }), {
                placeholder: t("assistant.form.partner.taxNumberHint"),
                keyboardType: "numbers-and-punctuation",
              })}
              {err("taxNumber")}
            </>
          ) : (
            <>
              {field(id("euVatNumber"), t("assistant.form.partner.euVatNumber"), value.euVatNumber ?? "", (v) => onChange({ euVatNumber: v.toUpperCase() }), { autoCapitalize: "characters" })}
              {err("euVatNumber")}
            </>
          )}
        </>
      ) : (
        <>
          {field(id("zipCode"), t("assistant.form.partner.zipCode"), value.zipCode ?? "", (v) => onChange({ zipCode: v }), { keyboardType: "numbers-and-punctuation" })}
          {err("zipCode")}
          {field(id("city"), t("assistant.form.partner.city"), value.city ?? "", (v) => onChange({ city: v }))}
          {err("city")}
          {field(id("address"), t("assistant.form.partner.address"), value.address ?? "", (v) => onChange({ address: v }))}
          {err("address")}
        </>
      )}
    </VStack>
  );
}
