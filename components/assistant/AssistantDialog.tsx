// components/assistant/AssistantDialog.tsx
// The assistant dialog: a centred 560 px dialog (880 px with the chat list open) or a bottom
// sheet on phones, with its own header, the optional saved-chat rail, a scrolling transcript
// and the composer pinned in the footer. Rendered once, by AssistantHost; the top-bar field,
// the phone header pill and the Főoldal card all open this same dialog.
import * as React from "react";
import { PanelLeft, SquarePen, Sparkles, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { AiConsentCard } from "@/components/assistant/AiConsentCard";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { ChatList, type ChatListItem } from "@/components/assistant/ChatList";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useAssistant, type AttachmentInfo } from "@/hooks/useAssistant";
import { logoPickerSupported, pickLogoFile } from "@/lib/companies/pick-logo";
import { useIconColors } from "@/lib/theme/icon-colors";

export const DIALOG_WIDTH = 560;
export const DIALOG_WIDTH_WITH_LIST = 880;

export type AssistantDialogProps = {
  open: boolean;
  onClose: () => void;
  assistant: ReturnType<typeof useAssistant>;
  conversations: ChatListItem[];
  railOpen: boolean;
  onToggleRail: () => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  logoUris: Record<string, string>;
  onLogoUri: (id: string, uri: string) => void;
  /** Text from the top-bar field that looked like a secret: shown in the composer, never sent. */
  seedText?: string;
  /** Set while the person has not agreed to the AI data sharing: the dialog shows only the consent card. */
  consent?: { onAgree: () => Promise<void> };
};

export function AssistantDialog({
  open,
  onClose,
  assistant,
  conversations,
  railOpen,
  onToggleRail,
  onNewChat,
  onOpenChat,
  onRename,
  onDelete,
  logoUris,
  onLogoUri,
  seedText,
  consent,
}: AssistantDialogProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const budgetExhausted = assistant.error === "token_budget";

  function sendWithAttachment(text: string, attachment?: AttachmentInfo) {
    void assistant.send(text, attachment ? { attachment } : undefined);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("assistant.title")}
      testID="assistant-panel"
      maxWidth={railOpen ? DIALOG_WIDTH_WITH_LIST : DIALOG_WIDTH}
      hideHeader
      bare
      footer={
        consent ? undefined : (
        <AssistantComposer
          onSend={sendWithAttachment}
          sending={assistant.sending}
          budgetExhausted={budgetExhausted}
          onSecureFormRequest={assistant.showSecureForm}
          seedText={seedText}
          attach={{
            supported: logoPickerSupported,
            pick: pickLogoFile,
            upload: async (base64) => {
              const info = await assistant.uploadAttachment(base64);
              if (info.mime !== "image/svg+xml") onLogoUri(info.id, `data:${info.mime};base64,${base64}`);
              return info;
            },
          }}
        />
        )
      }
    >
      <Box className="min-h-0 flex-1">
        <Box className="flex-row items-center gap-2.5 border-b border-line py-2 pl-[18px] pr-2.5 phone:py-1.5 phone:pl-4 phone:pr-2">
          <Button
            variant="tertiary"
            size="icon"
            className="phone:h-11 phone:w-11"
            accessibilityLabel={t("assistant.chats.title")}
            accessibilityState={{ expanded: railOpen }}
            testID="assistant-chats-toggle"
            onPress={onToggleRail}
          >
            <PanelLeft size={16} color={railOpen ? icons.primary : icons.muted} />
          </Button>
          <Box className="h-7 w-7 items-center justify-center rounded-full bg-primary-wash">
            <Sparkles size={14} color={icons.primary} />
          </Box>
          <Box className="min-w-0 flex-1">
            <Heading accessibilityRole="header" numberOfLines={1} className="font-heading text-base font-bold text-ink">
              {assistant.title ?? t("assistant.title")}
            </Heading>
            {assistant.title ? (
              <Text numberOfLines={1} className="text-xs text-muted-ink">
                {t("assistant.title")}
              </Text>
            ) : null}
          </Box>
          <Button
            variant="tertiary"
            size="icon"
            className="phone:h-11 phone:w-11"
            accessibilityLabel={t("assistant.newChat")}
            testID="assistant-new-chat"
            onPress={onNewChat}
          >
            <SquarePen size={16} color={icons.muted} />
          </Button>
          <Button
            variant="tertiary"
            size="icon"
            className="phone:h-11 phone:w-11"
            accessibilityLabel={t("ui.close")}
            testID="assistant-close"
            onPress={onClose}
          >
            <X size={18} color={icons.muted} />
          </Button>
        </Box>
        {consent ? (
          <AiConsentCard onAgree={consent.onAgree} onDecline={onClose} />
        ) : (
        <Box className="min-h-0 flex-1 flex-row">
          {railOpen ? (
            <Box testID="assistant-chat-rail" className="w-[300px] border-r border-line phone:w-full phone:border-r-0">
              <ChatList
                conversations={conversations}
                activeId={assistant.conversationId}
                onOpen={onOpenChat}
                onNew={onNewChat}
                onRename={onRename}
                onDelete={onDelete}
              />
            </Box>
          ) : null}
          <Box className={`min-h-0 min-w-0 flex-1 ${railOpen ? "phone:hidden" : ""}`}>
            <AssistantPanel assistant={assistant} logoUris={logoUris} onNavigate={onClose} />
          </Box>
        </Box>
        )}
      </Box>
    </Sheet>
  );
}
