// components/assistant/cards/ChoiceCard.tsx
// "Which one did you mean?" buttons for an ambiguous partner or product. The
// ids come from the server (resolved against this account), so pressing one is
// a deterministic answer, not free text the model has to interpret.
import { Check, ChevronRight } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { ChoiceOption } from "@/lib/assistant/cards";
import { useIconColors } from "@/lib/theme/icon-colors";

export type ChoiceCardProps = {
  kind: "partner" | "product";
  options: ChoiceOption[];
  onChoose: (option: ChoiceOption) => void;
  /** True while an answer is already on the way. */
  disabled?: boolean;
  /** Set once the user answered: that row is marked, the others are inert. */
  chosenId?: string;
};

export function ChoiceCard({ kind, options, onChoose, disabled = false, chosenId }: ChoiceCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const answered = chosenId !== undefined;
  return (
    <VStack
      accessibilityLabel={t(`assistant.choice.${kind}`)}
      className="gap-2.5 rounded-card border border-line bg-surface p-3.5"
      testID={`assistant-choice-${kind}`}
    >
      <Text className="text-[13px] font-semibold text-muted-ink">{t(`assistant.choice.${kind}`)}</Text>
      {options.map((option) => {
        const chosen = option.id === chosenId;
        const inert = disabled || answered;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={answered ? { selected: chosen, disabled: true } : { disabled }}
            disabled={inert}
            testID={`assistant-choice-${option.id}`}
            onPress={() => (inert ? undefined : onChoose(option))}
            className={`min-h-[52px] phone:min-h-[56px] flex-row items-center gap-2.5 rounded-control border px-3 py-2 data-[hover=true]:bg-wash2 ${
              chosen ? "border-primary bg-primary-wash" : answered ? "border-line bg-surface opacity-50" : "border-line bg-surface"
            }`}
          >
            <Box className="min-w-0 flex-1 gap-0.5">
              <Text className="text-sm font-semibold text-ink">{option.label}</Text>
              {option.detail ? <Text className="text-xs text-muted-ink">{option.detail}</Text> : null}
            </Box>
            {chosen ? <Check size={16} color={icons.primary} /> : <ChevronRight size={16} color={icons.muted} />}
          </Pressable>
        );
      })}
    </VStack>
  );
}
