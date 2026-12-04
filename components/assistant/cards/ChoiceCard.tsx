// components/assistant/cards/ChoiceCard.tsx
// "Which one did you mean?" buttons for an ambiguous partner or product. The
// ids come from the server (resolved against this account), so pressing one is
// a deterministic answer, not free text the model has to interpret.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { ChoiceOption } from "@/lib/assistant/cards";

export type ChoiceCardProps = {
  kind: "partner" | "product";
  options: ChoiceOption[];
  onChoose: (option: ChoiceOption) => void;
  /** True while an answer is already on the way. */
  disabled?: boolean;
};

export function ChoiceCard({ kind, options, onChoose, disabled = false }: ChoiceCardProps) {
  const { t } = useTranslation();
  return (
    <VStack className="gap-2 rounded-card border border-line bg-surface p-3" testID={`assistant-choice-${kind}`}>
      <Text className="text-xs font-semibold text-muted-ink">{t(`assistant.choice.${kind}`)}</Text>
      {options.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="button"
          accessibilityLabel={option.label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          testID={`assistant-choice-${option.id}`}
          onPress={() => (disabled ? undefined : onChoose(option))}
          className="rounded-control border border-line bg-surface px-3 py-2"
        >
          <Box className="gap-0.5">
            <Text className="text-sm font-medium text-ink">{option.label}</Text>
            {option.detail ? <Text className="text-xs text-muted-ink">{option.detail}</Text> : null}
          </Box>
        </Pressable>
      ))}
    </VStack>
  );
}
