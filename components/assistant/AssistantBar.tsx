// components/assistant/AssistantBar.tsx
// The narrow "Mit szeretnél csinálni?" bar under the Főoldal header (plan §6).
// Renders NOTHING unless the server says the assistant is on for this user
// (ASSISTANT_ENABLED + ASSISTANT_ALLOWED_ACCOUNTS), and opens the chat panel
// in a Sheet. Suggestion chips open the panel with that question already sent.
import * as React from "react";
import { Sparkles } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { AssistantPanel, ASSISTANT_SUGGESTION_KEYS } from "@/components/assistant/AssistantPanel";
import { useAssistantAvailable } from "@/hooks/useAssistant";
import { useIconColors } from "@/lib/theme/icon-colors";

export function AssistantBar() {
  const { t } = useTranslation();
  const icons = useIconColors();
  const available = useAssistantAvailable();
  const [open, setOpen] = React.useState(false);
  const [seed, setSeed] = React.useState<string | undefined>(undefined);

  if (!available) return null;

  function openPanel(nextSeed?: string) {
    setSeed(nextSeed);
    setOpen(true);
  }

  return (
    <VStack className="w-full gap-2" testID="assistant-section">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("assistant.barLabel")}
        testID="assistant-bar"
        onPress={() => openPanel()}
        className="h-11 w-full flex-row items-center gap-2 rounded-control border border-line bg-surface px-3"
      >
        <Sparkles size={16} color={icons.primary} />
        <Text className="min-w-0 flex-1 text-sm text-muted-ink">{t("assistant.barPlaceholder")}</Text>
      </Pressable>
      <HStack className="flex-wrap gap-2">
        {ASSISTANT_SUGGESTION_KEYS.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            testID={`assistant-bar-chip-${key}`}
            onPress={() => openPanel(t(`assistant.suggestions.${key}`))}
            className="rounded-full border border-line bg-surface px-3 py-1"
          >
            <Text className="text-xs text-ink">{t(`assistant.suggestions.${key}`)}</Text>
          </Pressable>
        ))}
      </HStack>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("assistant.title")}
        testID="assistant-panel"
      >
        {/* Remounted on every open so a closed conversation starts clean. */}
        {open ? <AssistantPanel key={seed ?? "free"} seed={seed} onNavigate={() => setOpen(false)} /> : <Box />}
      </Sheet>
    </VStack>
  );
}
