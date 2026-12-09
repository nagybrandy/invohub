// components/assistant/ThinkingRow.tsx
// "Dolgozom rajta…" in an assistant-bubble shape. The chat API answers with one
// JSON response, so there is no token streaming to fake.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";

export function ThinkingRow() {
  const { t } = useTranslation();
  return (
    <Box
      testID="assistant-thinking"
      accessibilityLiveRegion="polite"
      className="max-w-[88%] flex-row items-center gap-2 self-start rounded-[14px] rounded-bl-[4px] bg-neutral-wash px-3.5 py-2.5"
    >
      <Box className="flex-row items-center gap-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Box className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
        <Box className="h-1.5 w-1.5 rounded-full bg-primary opacity-60 animate-pulse motion-reduce:animate-none" />
        <Box className="h-1.5 w-1.5 rounded-full bg-primary opacity-30 animate-pulse motion-reduce:animate-none" />
      </Box>
      <Text className="text-sm text-muted-ink">{t("assistant.thinking")}</Text>
    </Box>
  );
}
