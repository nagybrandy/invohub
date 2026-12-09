// components/assistant/AssistantBar.tsx
// The "Mit szeretnél csinálni?" bar under the Főoldal header (plan §6). Renders
// NOTHING unless the server says the assistant is on for this user
// (ASSISTANT_ENABLED + ASSISTANT_ALLOWED_ACCOUNTS: no placeholder, no reserved
// height). It is an entry point only: the dialog itself is owned by AssistantHost
// (shared with the top-bar field). The bar opens it by the resume rule (the running chat if its
// last message is under 30 minutes old); a suggestion chip sends its question the same way.
// Kept for now (owner decision 2026-12-05) alongside the top-bar entry.
import * as React from "react";
import { ArrowUp, Sparkles } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { useAssistantHost } from "@/components/assistant/AssistantHost";
import { ASSISTANT_SUGGESTION_KEYS } from "@/components/assistant/AssistantPanel";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIconColors } from "@/lib/theme/icon-colors";

const FOCUS_RING = "web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary";

export function AssistantBar() {
  const { t } = useTranslation();
  const icons = useIconColors();
  const host = useAssistantHost();

  if (!host?.available) return null;

  return (
    <VStack className="w-full gap-2" testID="assistant-section">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("assistant.barLabel")}
        testID="assistant-bar"
        onPress={() => host.resume()}
        className={`h-[52px] w-full max-w-[720px] flex-row items-center gap-3 rounded-card border border-primary-line bg-surface pl-2.5 pr-2 shadow-card data-[hover=true]:border-primary ${FOCUS_RING}`}
      >
        <Box className="h-8 w-8 items-center justify-center rounded-full bg-primary-wash">
          <Sparkles size={16} color={icons.primary} />
        </Box>
        <Text className="min-w-0 flex-1 text-[15px] text-muted-ink">{t("assistant.barPlaceholder")}</Text>
        <Box
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          className="h-9 w-9 items-center justify-center rounded-control bg-primary"
        >
          <ArrowUp size={18} color="#ffffff" />
        </Box>
      </Pressable>
      <ScrollView
        testID="assistant-chips"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 pr-4 web:flex-wrap"
      >
        {ASSISTANT_SUGGESTION_KEYS.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            testID={`assistant-bar-chip-${key}`}
            onPress={() => host.ask(t(`assistant.suggestions.${key}`))}
            className={`h-9 phone:h-11 justify-center rounded-full border border-line-strong bg-surface px-3.5 ${FOCUS_RING}`}
          >
            <Text className="text-[13px] font-medium text-ink">{t(`assistant.suggestions.${key}`)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </VStack>
  );
}
