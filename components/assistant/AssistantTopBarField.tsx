// components/assistant/AssistantTopBarField.tsx
// Left side of the desktop top bar (spec §2.1): the assistant prompt field and the
// "Beszélgetések" button. Typing is never an action: Enter starts a NEW conversation with
// the text as its first message (continuing an older one is a click on a recent row).
// Focus with an empty field shows up to 5 recent chats plus "Új beszélgetés" and
// "Összes beszélgetés"; typing hides the list (the text is a question, not a filter).
// Secret-looking text is never sent: the panel opens with it in the composer instead.
import * as React from "react";
import { MessageSquare, Plus, Sparkles } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { relativeTimeLabel } from "@/lib/assistant/chat-groups";
import { looksLikeSecret } from "@/lib/assistant/secret-guard";
import { useIconColors } from "@/lib/theme/icon-colors";

export const TOPBAR_RECENT_LIMIT = 5;
const LIST_ID = "assistant-topbar-listbox";
const FOCUS_RING = "web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary";

export type TopBarChat = { id: string; title: string | null; updatedAt: Date };

export type AssistantTopBarFieldProps = {
  recent: TopBarChat[];
  /** Enter with text: open the panel on a NEW conversation and send it. */
  onAsk: (text: string) => void;
  /** Enter with text that looks like a secret: open the panel with it in the composer, send nothing. */
  onSecret: (text: string) => void;
  onOpenChat: (id: string) => void;
  onNewChat: () => void;
  onAllChats: () => void;
  /** The "Beszélgetések" button: panel on the most recent chat with the list open. */
  onOpenList: () => void;
};

export function isFocusShortcut(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }): boolean {
  return e.key.toLowerCase() === "k" && !!(e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}

function shortcutLabel(): string {
  if (Platform.OS !== "web" || typeof navigator === "undefined") return "";
  return /mac|iphone|ipad/i.test(navigator.platform ?? "") ? "⌘K" : "Ctrl K";
}

export function AssistantTopBarField({ recent, onAsk, onSecret, onOpenChat, onNewChat, onAllChats, onOpenList }: AssistantTopBarFieldProps) {
  const { t, i18n } = useTranslation();
  const icons = useIconColors();
  const inputRef = React.useRef<{ focus?: () => void; blur?: () => void } | null>(null);
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [text, setText] = React.useState("");
  const [focused, setFocused] = React.useState(false);
  const [active, setActive] = React.useState(-1);

  const chats = recent.slice(0, TOPBAR_RECENT_LIMIT);
  // rows: the recent chats, then "new", then "all"
  const total = chats.length + 2;
  const open = focused && text === "";
  const hint = shortcutLabel();

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (!isFocusShortcut(e)) return;
      // Not while another dialog is open.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      inputRef.current?.focus?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => () => void (closeTimer.current && clearTimeout(closeTimer.current)), []);

  function close() {
    setFocused(false);
    setActive(-1);
  }

  function pick(index: number) {
    close();
    if (index < chats.length) onOpenChat(chats[index].id);
    else if (index === chats.length) onNewChat();
    else onAllChats();
  }

  function submit() {
    const value = text.trim();
    if (value === "") {
      if (open && active >= 0) pick(active);
      return;
    }
    setText("");
    close();
    if (looksLikeSecret(value)) onSecret(value);
    else onAsk(value);
  }

  function onKeyPress(e: { nativeEvent?: { key?: string } }) {
    const k = e.nativeEvent?.key;
    if (k === "Escape") {
      close();
      inputRef.current?.blur?.();
    } else if (open && k === "ArrowDown") setActive((a) => (a + 1) % total);
    else if (open && k === "ArrowUp") setActive((a) => (a <= 0 ? total - 1 : a - 1));
  }

  const optionClass = (selected: boolean) =>
    `min-h-[40px] flex-row items-center gap-2 rounded-control px-2.5 ${selected ? "bg-primary-wash" : "data-[hover=true]:bg-neutral-wash"} ${FOCUS_RING}`;

  return (
    <HStack testID="assistant-topbar" className="min-w-0 flex-1 items-center gap-2">
      <Box className="relative min-w-[220px] max-w-[520px] flex-1">
        <Input className="h-9 rounded-control border-primary-line bg-surface">
          <Box className="pl-2.5">
            <Sparkles size={16} color={icons.primary} />
          </Box>
          <InputField
            ref={inputRef as never}
            testID="assistant-topbar-input"
            value={text}
            onChangeText={setText}
            onSubmitEditing={submit}
            onKeyPress={onKeyPress}
            onFocus={() => {
              if (closeTimer.current) clearTimeout(closeTimer.current);
              setFocused(true);
            }}
            // Rows are pressed after the blur: give the press a moment to land first.
            onBlur={() => {
              closeTimer.current = setTimeout(close, 150);
            }}
            placeholder={t("assistant.topbar.placeholder")}
            accessibilityLabel={t("assistant.topbar.label")}
            maxLength={4000}
            returnKeyType="send"
            {...({ role: "combobox", "aria-expanded": open, "aria-controls": LIST_ID, "aria-autocomplete": "list" } as Record<string, unknown>)}
          />
          {hint && text === "" ? (
            <Text accessibilityElementsHidden importantForAccessibility="no" className="pr-2.5 text-xs text-muted-ink">
              {hint}
            </Text>
          ) : null}
        </Input>
        {open ? (
          <VStack
            testID="assistant-topbar-list"
            nativeID={LIST_ID}
            className="absolute left-0 right-0 top-full z-50 mt-1 gap-0.5 rounded-menu border border-line-strong bg-surface p-1.5 shadow-menu"
            {...({ role: "listbox" } as Record<string, unknown>)}
          >
            <Text className="px-2.5 pb-0.5 pt-1 text-xs font-semibold text-muted-ink">{t("assistant.topbar.recent")}</Text>
            {chats.map((c, i) => (
              <Pressable
                key={c.id}
                testID="assistant-topbar-option"
                accessibilityRole="button"
                accessibilityState={{ selected: active === i }}
                onPress={() => pick(i)}
                className={optionClass(active === i)}
                {...({ role: "option", "aria-selected": active === i } as Record<string, unknown>)}
              >
                <Text numberOfLines={1} className="min-w-0 flex-1 text-sm text-ink">
                  {c.title ?? t("assistant.chats.untitled")}
                </Text>
                <Text className="text-xs text-muted-ink">{relativeTimeLabel(c.updatedAt, new Date(), i18n?.language ?? "hu")}</Text>
              </Pressable>
            ))}
            <Pressable
              testID="assistant-topbar-new"
              accessibilityRole="button"
              accessibilityState={{ selected: active === chats.length }}
              onPress={() => pick(chats.length)}
              className={optionClass(active === chats.length)}
            >
              <Plus size={16} color={icons.primary} />
              <Text className="text-sm font-medium text-primary">{t("assistant.topbar.newChat")}</Text>
            </Pressable>
            <Pressable
              testID="assistant-topbar-all"
              accessibilityRole="button"
              accessibilityState={{ selected: active === chats.length + 1 }}
              onPress={() => pick(chats.length + 1)}
              className={optionClass(active === chats.length + 1)}
            >
              <MessageSquare size={16} color={icons.muted} />
              <Text className="text-sm text-ink">{t("assistant.topbar.allChats")}</Text>
            </Pressable>
            <Text className="px-2.5 pt-1 text-xs text-muted-ink">
              {t("assistant.topbar.hintMove")} · {t("assistant.topbar.hintSend")} · {t("assistant.topbar.hintClose")}
            </Text>
          </VStack>
        ) : null}
      </Box>
      <Pressable
        testID="assistant-topbar-chats"
        accessibilityRole="button"
        accessibilityLabel={t("assistant.chats.title")}
        onPress={onOpenList}
        className={`h-9 flex-row items-center gap-1.5 rounded-control px-2.5 data-[hover=true]:bg-neutral-wash ${FOCUS_RING}`}
      >
        <MessageSquare size={16} color={icons.muted} />
        {/* The label hides below 1100 px (icon only, the accessibility label stays). */}
        <Text className="hidden text-sm font-medium text-ink min-[1100px]:flex">{t("assistant.chats.title")}</Text>
      </Pressable>
    </HStack>
  );
}
