// components/assistant/AssistantHost.tsx
// One assistant for the whole signed-in shell: it owns the chat state, the saved-chat list
// and the dialog. The AI button beside the bell (desktop top bar and phone header) and the
// "AI-beszélgetések" page are only entry points (they call toggle / resume / openWith /
// openChat / newChat from useAssistantHost()). Launcher rules (plan §4.2): every launcher
// resumes the running chat when its last message is under 30 minutes old (web remembers it
// across a reload) and Cmd/Ctrl+K opens and closes it.
// Where it shows (owner request 2026-12-09): from 1280 px a right-side panel that AppShell
// places with <AssistantDockSlot />; narrower, the centred dialog / phone bottom sheet. Its
// expand button opens the full-page view (/assistant, also in the menu), which shows the chat
// list beside the chat and renders through <AssistantPageSlot />; collapsing goes back to the
// panel. Moving between these places remounts the dialog; the draft and form edits survive via
// KeptState, and a running dictation via DictationProvider.
// Renders nothing extra, and every entry point disappears, unless the server says the
// assistant is on for this user (kill switch + allow-list): no placeholder, no "coming soon".
import * as React from "react";
import { useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { DictationProvider } from "@/components/assistant/DictationProvider";
import { AssistantDialog } from "@/components/assistant/AssistantDialog";
import { KeptStateProvider, pruneKept, type KeptStore } from "@/components/assistant/KeptState";
import { useAssistant, useAssistantAccess } from "@/hooks/useAssistant";
import { useAssistantConversations, type ConversationSummary } from "@/hooks/useAssistantConversations";
import {
  canDock,
  clearCurrentChat,
  isFocusShortcut,
  isResumable,
  readCurrentChat,
  RESUME_WINDOW_MS,
  writeCurrentChat,
} from "@/lib/assistant/launcher";
import { routes } from "@/lib/navigation";

const RAIL_PREF_KEY = "invohub.assistant.chatRail";
const NARROW_WIDTH = 768;

export type AssistantHostApi = {
  available: boolean;
  /** The server has answered whether the assistant is on (until then `available` is false). */
  ready: boolean;
  /** The panel / dialog is showing (the full-page view counts). */
  isOpen: boolean;
  /** The AI button: closes the open panel, else opens it by the resume rule. */
  toggle: () => void;
  /** The panel's expand button: the full-page view with the chat list. */
  openPage: () => void;
  /** Saved chats, newest first (for the top-bar dropdown). */
  recent: ConversationSummary[];
  /** The chat a launcher would resume right now (the phone pill shows its title), or null. */
  current: { title?: string } | null;
  /** Top-bar Enter / suggestion chips: sends the text into the running chat (resume rule), else a NEW one. */
  ask: (text: string) => void;
  /** Pill, Főoldal bar, Cmd/Ctrl+K: opens the running chat (resume rule), else an empty new one. */
  resume: () => void;
  /** Empty states and ?ask=: an empty new chat with the prompt in the composer. Never sends. */
  openWith: (opts: { prompt: string }) => void;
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
/** The docked panel, when there is one to show; AppShell renders it beside the page. */
const AssistantDockContext = React.createContext<React.ReactNode>(null);
/** The full-page view: the dialog to render, and how the /assistant page tells the host it is showing. */
const AssistantPageContext = React.createContext<{ dialog: React.ReactNode; setMounted: (on: boolean) => void } | null>(null);

/** Where the full-page view goes (the /assistant route). While mounted the dialog renders here, open. */
export function AssistantPageSlot() {
  const ctx = React.useContext(AssistantPageContext);
  const setMounted = ctx?.setMounted;
  React.useEffect(() => {
    if (!setMounted) return;
    setMounted(true);
    return () => setMounted(false);
  }, [setMounted]);
  return <>{ctx?.dialog ?? null}</>;
}

/** Leaves the full-page view: back where the person came from, else Főoldal. */
function leavePage() {
  const r = router as { canGoBack?: () => boolean; back?: () => void; replace?: (href: unknown) => void };
  if (r.canGoBack?.() && r.back) r.back();
  else r.replace?.(routes.dashboard);
}

/** Where the docked panel goes (desktop shell, beside the page content). Renders nothing otherwise. */
export function AssistantDockSlot() {
  return <>{React.useContext(AssistantDockContext)}</>;
}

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

export type AssistantHostProviderProps = {
  children: React.ReactNode;
  /** Test-only override for the measured window width (same pattern as AppShell). */
  viewportWidthForTest?: number;
};

export function AssistantHostProvider({ children, viewportWidthForTest }: AssistantHostProviderProps) {
  const { available, consented, agree, ready = true } = useAssistantAccess();
  const conversations = useAssistantConversations(available);
  const { refresh } = conversations;
  const assistant = useAssistant({ onSaved: () => void refresh() });
  const { width: measuredWidth } = useWindowDimensions();
  const width = viewportWidthForTest ?? measuredWidth;
  const narrow = width < NARROW_WIDTH;

  const [open, setOpen] = React.useState(false);
  const [railOpen, setRailOpen] = React.useState(readRailPref);
  const [logoUris, setLogoUris] = React.useState<Record<string, string>>({});
  const [seed, setSeed] = React.useState<string | undefined>(undefined);
  // Bumped by openWith so the same prompt twice still refills the composer (it is remounted).
  const [seedNonce, setSeedNonce] = React.useState(0);
  // Moves on whenever another conversation takes the composer (new chat / open chat): ends a running dictation.
  const [chatNonce, setChatNonce] = React.useState(0);
  // The /assistant page is showing: the dialog renders there, open, with the chat list.
  const [page, setPage] = React.useState(false);
  // The composer draft and form edits, kept here so docking / undocking (which remounts the
  // dialog in another place of the tree) does not lose them. In memory only.
  const [kept] = React.useState<KeptStore>(() => new Map());
  // A new composer (seedNonce moved on) never comes back: drop the old drafts, which may hold
  // secret-looking text from askSecret.
  React.useEffect(() => pruneKept(kept, "composer:", `composer:${seedNonce}:`), [kept, seedNonce]);
  const docked = canDock(width);

  // Resume rule. Activity = the user (or an auto-continue) sending in this chat; a chat
  // opened from the list also counts by its saved updatedAt.
  const [localActivity, setLocalActivity] = React.useState<number | null>(null);
  // Web: the chat that was running before a reload (read once, before any effect clears it).
  const remembered = React.useRef(readCurrentChat());
  const { sending, conversationId, messages } = assistant;
  React.useEffect(() => {
    if (sending) setLocalActivity(Date.now());
  }, [sending]);
  React.useEffect(() => {
    if (conversationId && localActivity != null) writeCurrentChat({ id: conversationId, at: localActivity });
  }, [conversationId, localActivity]);

  const savedUpdatedAt = conversationId ? conversations.conversations.find((c) => c.id === conversationId)?.updatedAt : undefined;
  const lastActivityAt = Math.max(localActivity ?? -Infinity, savedUpdatedAt ? new Date(savedUpdatedAt).getTime() : -Infinity);

  /** What a launcher would open now: the chat in memory, the one remembered across a reload, or a new one. */
  function resumeTarget(now = Date.now()): { kind: "current" } | { kind: "remembered"; id: string } | { kind: "new" } {
    if (isResumable({ hasMessages: messages.length > 0, lastActivityAt: Number.isFinite(lastActivityAt) ? lastActivityAt : null, now })) {
      return { kind: "current" };
    }
    const saved = remembered.current;
    if (
      !conversationId &&
      messages.length === 0 &&
      saved &&
      conversations.conversations.some((c) => c.id === saved.id) &&
      isResumable({ hasMessages: true, lastActivityAt: saved.at, now })) {
      return { kind: "remembered", id: saved.id };
    }
    return { kind: "new" };
  }
  const target = resumeTarget();
  const titleOf = (id: string | undefined) => (id ? (conversations.conversations.find((c) => c.id === id)?.title ?? undefined) : undefined);
  // Re-render when the resume window runs out, so the phone pill drops its "in progress" state.
  const [, expire] = React.useReducer((n: number) => n + 1, 0);
  const expiresAt =
    target.kind === "current" ? lastActivityAt + RESUME_WINDOW_MS : target.kind === "remembered" ? (remembered.current?.at ?? 0) + RESUME_WINDOW_MS : null;
  React.useEffect(() => {
    if (expiresAt == null) return;
    const timer = setTimeout(expire, Math.max(0, expiresAt - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const current =
    target.kind === "current"
      ? { title: assistant.title ?? titleOf(conversationId) }
      : target.kind === "remembered"
        ? { title: titleOf(target.id) }
        : null;

  const setRail = React.useCallback((value: boolean, remember = true) => {
    setRailOpen(value);
    if (remember) writeRailPref(value);
  }, []);

  const forget = React.useCallback(() => {
    setLocalActivity(null);
    remembered.current = null;
    clearCurrentChat();
    expire(); // the ref change alone would not re-render the launchers
  }, []);

  // The server says the chat is gone (deleted elsewhere): never offer to resume it.
  React.useEffect(() => {
    if (assistant.error === "conversation_gone") forget();
  }, [assistant.error, forget]);

  const startNew = React.useCallback(() => {
    setChatNonce((n) => n + 1);
    assistant.reset();
    setSeed(undefined);
    forget();
    setOpen(true);
    if (narrow) setRailOpen(false);
  }, [assistant, narrow, forget]);

  const openSaved = React.useCallback(
    (id: string) => {
      setChatNonce((n) => n + 1);
      setSeed(undefined);
      setLocalActivity(null);
      remembered.current = null;
      setOpen(true);
      if (narrow) setRailOpen(false);
      return assistant.open(id);
    },
    [assistant, narrow],
  );

  // Latest values for the window key listener (registered once).
  const latest = React.useRef({ open, docked, page, available, resume: () => {}, close: () => {} });

  const api = React.useMemo<AssistantHostApi>(
    () => ({
      available,
      ready,
      isOpen: open || page,
      toggle: () => {
        if (page) return; // the full page has its own close and collapse buttons
        if (open) setOpen(false);
        else latest.current.resume();
      },
      openPage: () => {
        setOpen(true);
        router.push(routes.assistant);
      },
      recent: conversations.conversations,
      current,
      ask: (text) => {
        if (!consented) {
          // No consent yet: keep the text in the composer for after "Elfogadom"; send nothing.
          startNew();
          setSeed(text);
          setSeedNonce((n) => n + 1);
          return;
        }
        const to = resumeTarget();
        if (to.kind === "current") {
          setOpen(true);
          if (sending) {
            // An answer is still on its way: a second request now could fork the chat. The text
            // waits in the composer instead.
            setSeed(text);
            setSeedNonce((n) => n + 1);
          } else {
            setSeed(undefined);
            void assistant.send(text);
          }
        } else if (to.kind === "remembered") {
          void Promise.resolve(openSaved(to.id)).then(() => assistant.send(text));
        } else {
          startNew();
          void assistant.send(text);
        }
      },
      resume: () => {
        const to = resumeTarget();
        if (to.kind === "current") {
          setSeed(undefined);
          setOpen(true);
        } else if (to.kind === "remembered") void openSaved(to.id);
        else startNew();
      },
      openWith: ({ prompt }) => {
        startNew();
        const text = prompt.trim();
        setSeed(text === "" ? undefined : text);
        setSeedNonce((n) => n + 1);
      },
      askSecret: (text) => {
        startNew();
        setSeed(text);
        setSeedNonce((n) => n + 1);
      },
      openChat: (id) => void openSaved(id),
      openList: () => {
        setSeed(undefined);
        setOpen(true);
        setRail(true, false);
        const latest = conversations.conversations[0];
        setLocalActivity(null);
        remembered.current = null;
        if (latest) void assistant.open(latest.id);
        else {
          assistant.reset();
          clearCurrentChat();
        }
      },
      showAllChats: () => {
        setSeed(undefined);
        setOpen(true);
        setRail(true, false);
      },
      newChat: startNew,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [available, ready, open, page, consented, conversations.conversations, assistant, startNew, openSaved, setRail, lastActivityAt, current?.title, target.kind],
  );

  const close = React.useCallback(() => setOpen(false), []);
  latest.current = { open, docked, page, available, resume: api.resume, close };

  const setPageMounted = React.useCallback(
    (on: boolean) => {
      setPage(on);
      if (on) {
        setOpen(true);
        // The full page is where the chat list lives: show it (not remembered as a preference).
        setRail(true, false);
      }
    },
    [setRail],
  );

  // Cmd/Ctrl+K opens the assistant (resume rule) and, pressed again, closes it. Esc inside the
  // docked panel closes it (the centred dialog handles its own Esc). Web only.
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function" || typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      const s = latest.current;
      if (!s.available) return;
      if (isFocusShortcut(e)) {
        if (s.page) {
          // The full page is the assistant: go to its composer.
          e.preventDefault();
          (document.querySelector('[data-testid="assistant-page"] [data-testid="assistant-input"]') as HTMLElement | null)?.focus?.();
          return;
        }
        if (s.open) {
          if (s.docked) {
            // Docked and the page has focus: go to the composer instead of closing.
            const dock = document.querySelector('[data-testid="assistant-dock"]');
            if (dock && !dock.contains(document.activeElement)) {
              e.preventDefault();
              (dock.querySelector('[data-testid="assistant-input"]') as HTMLElement | null)?.focus?.();
              return;
            }
          } else if (document.querySelectorAll('[aria-modal="true"]').length > 1) {
            // Another dialog sits on top of the assistant: leave both alone.
            return;
          }
          e.preventDefault();
          s.close();
          return;
        }
        // Not while another dialog is open.
        if (document.querySelector('[aria-modal="true"]')) return;
        e.preventDefault();
        s.resume();
        return;
      }
      if (e.key === "Escape" && s.open && s.docked) {
        const dock = document.querySelector('[data-testid="assistant-dock"]');
        if (dock && document.activeElement && dock.contains(document.activeElement)) {
          e.preventDefault();
          s.close();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dialog = available ? (
    <AssistantDialog
      open={page || open}
      onClose={
        page
          ? () => {
              setOpen(false);
              leavePage();
            }
          : close
      }
      assistant={assistant}
      conversations={conversations.conversations}
      railOpen={railOpen}
      onToggleRail={() => setRail(!railOpen)}
      onNewChat={startNew}
      onOpenChat={api.openChat}
      onRename={conversations.rename}
      onDelete={async (id) => {
        await conversations.remove(id);
        if (readCurrentChat()?.id === id) clearCurrentChat();
        if (remembered.current?.id === id) remembered.current = null;
        // Deleting the open chat: open the next one, or the empty state.
        if (assistant.conversationId === id) {
          setLocalActivity(null);
          setChatNonce((n) => n + 1);
          const next = conversations.conversations.find((c) => c.id !== id);
          if (next) void assistant.open(next.id);
          else assistant.reset();
        }
      }}
      logoUris={logoUris}
      onLogoUri={(id, uri) => setLogoUris((prev) => ({ ...prev, [id]: uri }))}
      seedText={seed}
      composerKey={seedNonce}
      variant={page ? "page" : docked ? "dock" : "sheet"}
      onExpand={page ? undefined : api.openPage}
      onCollapse={
        page
          ? () => {
              setOpen(true);
              leavePage();
            }
          : undefined
      }
      consent={consented ? undefined : { onAgree: agree }}
    />
  ) : null;

  return (
    <AssistantHostContext.Provider value={api}>
      <KeptStateProvider store={kept}>
        <DictationProvider active={open} sessionKey={`${seedNonce}:${chatNonce}`}>
          <AssistantPageContext.Provider value={{ dialog: page ? dialog : null, setMounted: setPageMounted }}>
            <AssistantDockContext.Provider value={!page && docked && open ? dialog : null}>
              {children}
              {page || docked ? null : dialog}
            </AssistantDockContext.Provider>
          </AssistantPageContext.Provider>
        </DictationProvider>
      </KeptStateProvider>
    </AssistantHostContext.Provider>
  );
}
