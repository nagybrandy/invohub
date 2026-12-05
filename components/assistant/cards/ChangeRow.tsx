// components/assistant/cards/ChangeRow.tsx
// One changed field: label, old value struck through, arrow, new value bold.
// Free text is rendered verbatim in a Text (never as markup or a link).
import { useTranslation } from "react-i18next";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { FieldChange, FieldValue } from "@/lib/assistant/cards";
import { fieldLabelKey, valueLabel } from "@/lib/assistant/field-labels";

export function ChangeRow({ change }: { change: FieldChange }) {
  const { t } = useTranslation();
  const label = t(fieldLabelKey(change.field));
  const show = (v: FieldValue): string => {
    const resolved = valueLabel(change.field, v);
    if (!resolved) return t("assistant.change.empty");
    return "raw" in resolved ? resolved.raw : t(resolved.key, resolved.options);
  };
  const from = show(change.from);
  const to = show(change.to);
  return (
    <VStack
      accessible
      accessibilityLabel={t("assistant.change.a11y", { label, from, to })}
      className="gap-0.5 border-t border-line py-2"
      testID={`assistant-change-${change.field}`}
    >
      <Text className="text-xs text-muted-ink">{label}</Text>
      <Text className="text-sm text-ink">
        <Text className="text-sm text-muted-ink line-through">{from}</Text>
        <Text className="text-sm text-muted-ink">{"  →  "}</Text>
        <Text className="text-sm font-semibold text-ink">{to}</Text>
      </Text>
    </VStack>
  );
}
