// components/assistant/AssistantBar.tsx
// The "Mit szeretnél csinálni?" bar under the Főoldal header (plan §6). Renders
// NOTHING unless the server says the assistant is on for this user
// (ASSISTANT_ENABLED + ASSISTANT_ALLOWED_ACCOUNTS: no placeholder, no reserved
// height). Opens the chat in a Sheet: a centred 560 px dialog, or a bottom
// sheet on phones, with its own header, a scrolling transcript and the
// composer pinned in the footer. Suggestion chips open it with that question sent.
import * as React from "react";
import { ArrowUp, RotateCcw, Sparkles, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";
import { AssistantPanel, ASSISTANT_SUGGESTION_KEYS } from "@/components/assistant/AssistantPanel";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Pressable } from "@/components/ui/pressable";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useAssistant, useAssistantAvailable, type AttachmentInfo } from "@/hooks/useAssistant";
import { logoPickerSupported, pickLogoFile } from "@/lib/companies/pick-logo";
import { useIconColors } from "@/lib/theme/icon-colors";

const FOCUS_RING = "web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary";

export function AssistantBar() {
  const { t } = useTranslation();
  const icons = useIconColors();
  const available = useAssistantAvailable();
  const assistant = useAssistant();
  const [open, setOpen] = React.useState(false);
  // Local copies of PNG/JPEG logos the user attached (browser only, for previews).
  const [logoUris, setLogoUris] = React.useState<Record<string, string>>({});

  if (!available) return null;

  function openPanel(seed?: string) {
    assistant.reset();
    setOpen(true);
    if (seed) void assistant.send(seed);
  }

  function sendWithAttachment(text: string, attachment?: AttachmentInfo) {
    void assistant.send(text, attachment ? { attachment } : undefined);
  }

  const budgetExhausted = assistant.error === "token_budget";

  return (
    <VStack className="w-full gap-2" testID="assistant-section">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("assistant.barLabel")}
        testID="assistant-bar"
        onPress={() => openPanel()}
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
            onPress={() => openPanel(t(`assistant.suggestions.${key}`))}
            className={`h-9 phone:h-11 justify-center rounded-full border border-line-strong bg-surface px-3.5 ${FOCUS_RING}`}
          >
            <Text className="text-[13px] font-medium text-ink">{t(`assistant.suggestions.${key}`)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("assistant.title")}
        testID="assistant-panel"
        maxWidth={560}
        hideHeader
        bare
        footer={
          <AssistantComposer
            onSend={sendWithAttachment}
            sending={assistant.sending}
            budgetExhausted={budgetExhausted}
            onSecureFormRequest={assistant.showSecureForm}
            attach={{
              supported: logoPickerSupported,
              pick: pickLogoFile,
              upload: async (base64) => {
                const info = await assistant.uploadAttachment(base64);
                if (info.mime !== "image/svg+xml") {
                  setLogoUris((prev) => ({ ...prev, [info.id]: `data:${info.mime};base64,${base64}` }));
                }
                return info;
              },
            }}
          />
        }
      >
        <Box className="min-h-0 flex-1">
          <Box className="flex-row items-center gap-2.5 border-b border-line py-2 pl-[18px] pr-2.5 phone:py-1.5 phone:pl-4 phone:pr-2">
            <Box className="h-7 w-7 items-center justify-center rounded-full bg-primary-wash">
              <Sparkles size={14} color={icons.primary} />
            </Box>
            <Heading accessibilityRole="header" className="flex-1 font-heading text-base font-bold text-ink">
              {t("assistant.title")}
            </Heading>
            <Button
              variant="tertiary"
              size="icon"
              className="phone:h-11 phone:w-11"
              accessibilityLabel={t("assistant.newChat")}
              testID="assistant-new-chat"
              onPress={() => assistant.reset()}
            >
              <RotateCcw size={16} color={icons.muted} />
            </Button>
            <Button
              variant="tertiary"
              size="icon"
              className="phone:h-11 phone:w-11"
              accessibilityLabel={t("ui.close")}
              testID="assistant-close"
              onPress={() => setOpen(false)}
            >
              <X size={18} color={icons.muted} />
            </Button>
          </Box>
          <AssistantPanel assistant={assistant} logoUris={logoUris} onNavigate={() => setOpen(false)} />
        </Box>
      </Sheet>
    </VStack>
  );
}
