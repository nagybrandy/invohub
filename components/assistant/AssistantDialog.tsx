// components/assistant/AssistantDialog.tsx
// The assistant dialog: a centred 560 px dialog (880 px with the chat list open) or a bottom
// sheet on phones, with its own header, the optional saved-chat rail, a scrolling transcript
// and the composer right under the latest message (inside the transcript, 2026-12-09). Rendered once, by AssistantHost; the top-bar field,
// the phone header pill and the Főoldal card all open this same dialog.
// Docked (plan §4.2, from 1280 px; the default there since 2026-12-09): the same header,
// transcript and composer as a 440 px right-side panel under the top strip, no scrim,
// role="complementary", so the page stays usable. The chat list then opens as a drawer over
// the panel. Its expand button opens the full-page view ("page": the /assistant route), which
// shows the chat list beside the chat and has collapse (back to the panel) and close buttons.
import * as React from "react";
import { Maximize2, Minimize2, PanelLeft, SquarePen, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { AiConsentCard } from "@/components/assistant/AiConsentCard";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { ChatList, type ChatListItem } from "@/components/assistant/ChatList";
import { AiMark } from "@/components/brand/AiMark";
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
  /** Changing it gives a fresh composer, so a prefill (openWith) lands even when the text repeats. */
  composerKey?: number;
  /** sheet: centred dialog / phone bottom sheet. dock: right-side panel. page: the full-page view. */
  variant?: "sheet" | "dock" | "page";
  /** The header's expand button (panel / dialog to the full-page view). */
  onExpand?: () => void;
  /** The full page's collapse button (back to the panel). */
  onCollapse?: () => void;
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
  composerKey,
  variant = "sheet",
  onExpand,
  onCollapse,
  consent,
}: AssistantDialogProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const budgetExhausted = assistant.error === "token_budget";
  const docked = variant === "dock";
  const page = variant === "page";

  function sendWithAttachment(text: string, attachment?: AttachmentInfo) {
    void assistant.send(text, attachment ? { attachment } : undefined);
  }

  const composer = consent ? undefined : (
    <AssistantComposer
      key={composerKey}
      onSend={sendWithAttachment}
      sending={assistant.sending}
      budgetExhausted={budgetExhausted}
      onSecureFormRequest={assistant.showSecureForm}
      seedText={seedText}
      keepPrefix={`composer:${composerKey ?? 0}`}
      inline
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
  );

  const header = (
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
      <AiMark size={20} testID="assistant-header-mark" />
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
      {onExpand ? (
        <Button
          variant="tertiary"
          size="icon"
          className="phone:h-11 phone:w-11"
          accessibilityLabel={t("assistant.launcher.expand")}
          testID="assistant-expand"
          onPress={onExpand}
        >
          <Maximize2 size={16} color={icons.muted} />
        </Button>
      ) : null}
      {onCollapse ? (
        <Button
          variant="tertiary"
          size="icon"
          className="phone:h-11 phone:w-11"
          accessibilityLabel={t("assistant.launcher.collapse")}
          testID="assistant-collapse"
          onPress={onCollapse}
        >
          <Minimize2 size={16} color={icons.muted} />
        </Button>
      ) : null}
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
  );

  const rail = (
    <ChatList
      conversations={conversations}
      activeId={assistant.conversationId}
      onOpen={onOpenChat}
      onNew={onNewChat}
      onRename={onRename}
      onDelete={onDelete}
    />
  );

  // Docked, the page stays usable beside the chat: following a card link keeps the panel open.
  // On the full page a card link leaves the page (the route changes), which is what the person asked for.
  const transcript = <AssistantPanel assistant={assistant} logoUris={logoUris} onNavigate={docked || page ? undefined : onClose} composer={composer} />;

  const body = consent ? (
    <AiConsentCard onAgree={consent.onAgree} onDecline={onClose} />
  ) : (
    <Box className="min-h-0 flex-1 flex-row">
      {railOpen ? (
        <Box testID="assistant-chat-rail" className="w-[300px] border-r border-line phone:w-full phone:border-r-0">
          {rail}
        </Box>
      ) : null}
      <Box className={`min-h-0 min-w-0 flex-1 ${railOpen ? "phone:hidden" : ""}`}>{transcript}</Box>
    </Box>
  );

  if (page) {
    return (
      <Box testID="assistant-page" accessibilityLabel={t("assistant.title")} className="min-h-0 flex-1 bg-surface">
        {header}
        {body}
      </Box>
    );
  }

  if (docked) {
    if (!open) return null;
    return (
      <Box
        testID="assistant-dock"
        accessibilityLabel={t("assistant.title")}
        // DOCK_WIDTH (440) as a literal class: NativeWind cannot read a variable.
        className="min-h-0 w-[440px] shrink-0 border-l border-line bg-surface"
        {...({ role: "complementary" } as Record<string, unknown>)}
      >
        {header}
        <Box className="relative min-h-0 flex-1">
          {consent ? <AiConsentCard onAgree={consent.onAgree} onDecline={onClose} /> : transcript}
          {railOpen && !consent ? (
            // A drawer over the panel: 440 px has no room for the list beside the chat.
            <Box testID="assistant-chat-rail" className="absolute inset-0 z-10 bg-surface">
              {rail}
            </Box>
          ) : null}
        </Box>
      </Box>
    );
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
    >
      <Box className="min-h-0 flex-1">
        {header}
        {body}
      </Box>
    </Sheet>
  );
}
