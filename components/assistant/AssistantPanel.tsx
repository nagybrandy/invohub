// components/assistant/AssistantPanel.tsx
// Chat transcript + input. Rendered inside a Sheet (dialog on desktop, bottom
// sheet on phones; the web Sheet supplies the focus trap and Esc). Slice 1 is
// read-only: bubbles, a working state and a one-line note saying so.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useAssistant } from "@/hooks/useAssistant";

export const ASSISTANT_SUGGESTION_KEYS = ["unpaid", "overdue", "latest"] as const;

export type AssistantPanelProps = {
  /** Sent once when the panel opens (a suggestion chip pressed on the bar). */
  seed?: string;
};

export function AssistantPanel({ seed }: AssistantPanelProps) {
  const { t } = useTranslation();
  const { messages, sending, error, send } = useAssistant();
  const [draft, setDraft] = React.useState("");
  const seeded = React.useRef(false);

  React.useEffect(() => {
    if (seed && !seeded.current) {
      seeded.current = true;
      void send(seed);
    }
  }, [seed, send]);

  function submit(text: string) {
    const value = text.trim();
    if (!value || sending) return;
    setDraft("");
    void send(value);
  }

  return (
    <VStack className="gap-3" testID="assistant-panel-body">
      <Text className="text-xs text-muted-ink">{t("assistant.readOnlyNote")}</Text>

      {/* Polite live region: new answers are announced without stealing focus. */}
      <VStack className="gap-2" accessibilityLiveRegion="polite" testID="assistant-transcript">
        {messages.length === 0 && !sending ? (
          <HStack className="flex-wrap gap-2">
            {ASSISTANT_SUGGESTION_KEYS.map((key) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                testID={`assistant-suggestion-${key}`}
                onPress={() => submit(t(`assistant.suggestions.${key}`))}
                className="rounded-full border border-line bg-surface px-3 py-1.5"
              >
                <Text className="text-sm text-ink">{t(`assistant.suggestions.${key}`)}</Text>
              </Pressable>
            ))}
          </HStack>
        ) : null}

        {messages.map((m, i) => (
          <Box
            key={i}
            testID={`assistant-message-${m.role}`}
            className={
              m.role === "user"
                ? "max-w-[85%] self-end rounded-control bg-primary px-3 py-2"
                : "max-w-[85%] self-start rounded-control bg-neutral-wash px-3 py-2"
            }
          >
            <Text className={m.role === "user" ? "text-sm text-primary-foreground" : "text-sm text-ink"}>
              {m.content}
            </Text>
          </Box>
        ))}

        {sending ? <Text className="text-sm text-muted-ink">{t("assistant.thinking")}</Text> : null}
        {error ? (
          <Text className="text-sm text-destructive" testID="assistant-error">
            {t(`assistant.errors.${error}`, { defaultValue: t("assistant.errors.generic") })}
          </Text>
        ) : null}
      </VStack>

      <HStack className="items-center gap-2">
        <Input className="min-w-0 flex-1">
          <InputField
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => submit(draft)}
            placeholder={t("assistant.inputPlaceholder")}
            accessibilityLabel={t("assistant.inputLabel")}
            testID="assistant-input"
            returnKeyType="send"
            maxLength={4000}
          />
        </Input>
        <Button
          size="md"
          onPress={() => submit(draft)}
          isDisabled={sending || draft.trim() === ""}
          accessibilityLabel={t("assistant.send")}
          testID="assistant-send"
        >
          <ButtonText>{t("assistant.send")}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
}
