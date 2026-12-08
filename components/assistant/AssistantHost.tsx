// components/assistant/AssistantHost.tsx
// One assistant for the whole signed-in shell: it owns the chat state, the saved-chat list
// and the dialog. The top-bar field, the phone header pill and the Főoldal card are only
// entry points (they call ask / openChat / openList / newChat from useAssistantHost()).
// Renders nothing extra, and every entry point disappears, unless the server says the
// assistant is on for this user (kill switch + allow-list): no placeholder, no "coming soon".
import * as React from "react";
import { useWindowDimensions } from "react-native";
import { AssistantDialog } from "@/components/assistant/AssistantDialog";
import { useAssistant, useAssistantAccess } from "@/hooks/useAssistant";
import { useAssistantConversations, type ConversationSummary } from "@/hooks/useAssistantConversations";

const RAIL_PREF_KEY = "invohub.assistant.chatRail";
const NARROW_WIDTH = 768;

export type AssistantHostApi = {
  available: boolean;
  /** Saved chats, newest first (for the top-bar dropdown). */
  recent: ConversationSummary[];
  /** Top-bar Enter: a NEW conversation with this text as its first message. */
  ask: (text: string) => void;
  /** Top-bar text that looked like a secret: opens the panel with it in the composer, sends nothing. */
  askSecret: (text: string) => void;
  openChat: (id: string) => void;
  /** "Beszélgetések": the most recent chat with the list open. */
  openList: () => void;
  /** "Összes beszélgetés": the panel with the list forced open. */
  showAllChats: () => void;
  newChat: () => void;
};

const AssistantHostContext = React.createContext<AssistantHostApi | null>(null);

/** Null outside the provider (e.g. isolated component tests): entry points then render nothing. */
export function useAssistantHost(): AssistantHostApi | null {
  return React.useContext(AssistantHostContext);
}

function readRailPref(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(RAIL_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writeRailPref(open: boolean) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(RAIL_PREF_KEY, open ? "1" : "0");
  } catch {
    // A UI preference only; losing it is fine.
  }
}

export function AssistantHostProvider({ children }: { children: React.ReactNode }) {
  const { available, consented, agree } = useAssistantAccess();
  const conversations = useAssistantConversations(available);
  const { refresh } = conversations;
  const assistant = useAssistant({ onSaved: () => void refresh() });
  const { width } = useWindowDimensions();
  const narrow = width < NARROW_WIDTH;

  const [open, setOpen] = React.useState(false);
  const [railOpen, setRailOpen] = React.useState(readRailPref);
  const [logoUris, setLogoUris] = React.useState<Record<string, string>>({});
  const [seed, setSeed] = React.useState<string | undefined>(undefined);

  const setRail = React.useCallback((value: boolean, remember = true) => {
    setRailOpen(value);
    if (remember) writeRailPref(value);
  }, []);

  const startNew = React.useCallback(() => {
    assistant.reset();
    setSeed(undefined);
    setOpen(true);
    if (narrow) setRailOpen(false);
  }, [assistant, narrow]);

  const api = React.useMemo<AssistantHostApi>(
    () => ({
      available,
      recent: conversations.conversations,
      ask: (text) => {
        startNew();
        // No consent yet: keep the text in the composer for after "Elfogadom"; send nothing.
        if (!consented) setSeed(text);
        else void assistant.send(text);
      },
      askSecret: (text) => {
        assistant.reset();
        setOpen(true);
        // A fresh object each time is not needed: the text itself changes the composer.
        setSeed(text);
      },
      openChat: (id) => {
        setSeed(undefined);
        setOpen(true);
        if (narrow) setRailOpen(false);
        void assistant.open(id);
      },
      openList: () => {
        setSeed(undefined);
        setOpen(true);
        setRail(true, false);
        const latest = conversations.conversations[0];
        if (latest) void assistant.open(latest.id);
        else assistant.reset();
      },
      showAllChats: () => {
        setSeed(undefined);
        setOpen(true);
        setRail(true, false);
      },
      newChat: startNew,
    }),
    [available, consented, conversations.conversations, assistant, startNew, narrow, setRail],
  );

  return (
    <AssistantHostContext.Provider value={api}>
      {children}
      {available ? (
        <AssistantDialog
          open={open}
          onClose={() => setOpen(false)}
          assistant={assistant}
          conversations={conversations.conversations}
          railOpen={railOpen}
          onToggleRail={() => setRail(!railOpen)}
          onNewChat={startNew}
          onOpenChat={api.openChat}
          onRename={conversations.rename}
          onDelete={async (id) => {
            await conversations.remove(id);
            // Deleting the open chat: open the next one, or the empty state.
            if (assistant.conversationId === id) {
              const next = conversations.conversations.find((c) => c.id !== id);
              if (next) void assistant.open(next.id);
              else assistant.reset();
            }
          }}
          logoUris={logoUris}
          onLogoUri={(id, uri) => setLogoUris((prev) => ({ ...prev, [id]: uri }))}
          seedText={seed}
          consent={consented ? undefined : { onAgree: agree }}
        />
      ) : null}
    </AssistantHostContext.Provider>
  );
}
