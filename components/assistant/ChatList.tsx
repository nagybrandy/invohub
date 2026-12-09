// components/assistant/ChatList.tsx
// The saved-chat list (spec §2.2): "Új beszélgetés", a title filter, groups Ma / Tegnap /
// Korábban, a row menu with rename and delete, and the retention note. The filter runs on
// the client over titles only: no chat text is searched and nothing is sent to the server.
// Delete always goes through a confirm dialog because it is a real delete (no undo).
import * as React from "react";
import { Pencil, SquarePen, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { OverflowMenu } from "@/components/layout/OverflowMenu";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { groupConversations, matchesTitle, relativeTimeLabel } from "@/lib/assistant/chat-groups";
import { useIconColors } from "@/lib/theme/icon-colors";

export const CHAT_TITLE_MAX = 80;

export type ChatListItem = { id: string; title: string | null; updatedAt: Date };

export type ChatListProps = {
  conversations: ChatListItem[];
  activeId?: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** Injectable clock for grouping (tests). */
  now?: Date;
};

export function ChatList({ conversations, activeId, onOpen, onNew, onRename, onDelete, now }: ChatListProps) {
  const { t, i18n } = useTranslation();
  const icons = useIconColors();
  const [query, setQuery] = React.useState("");
  const [renaming, setRenaming] = React.useState<{ id: string; value: string } | null>(null);
  const [deleting, setDeleting] = React.useState<ChatListItem | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const clock = now ?? new Date();
  const visible = conversations.filter((c) => matchesTitle(c.title, query));
  const groups = groupConversations(visible, clock);
  const titleOf = (c: ChatListItem) => c.title ?? t("assistant.chats.untitled");

  async function saveRename() {
    if (!renaming) return;
    const value = renaming.value.trim();
    if (value === "" || value.length > CHAT_TITLE_MAX) return;
    setFailed(false);
    try {
      await onRename(renaming.id, value);
      setRenaming(null);
    } catch {
      setFailed(true);
    }
  }

  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onDelete(deleting.id);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  return (
    <VStack testID="chat-list" className="min-h-0 flex-1 gap-3 bg-background p-3">
      <Button variant="secondary" size="md" testID="chat-new" className="phone:h-11" onPress={onNew} accessibilityLabel={t("assistant.topbar.newChat")}>
        <SquarePen size={16} color={icons.primary} />
        <Text className="text-sm font-semibold text-primary">{t("assistant.topbar.newChat")}</Text>
      </Button>

      {conversations.length > 0 ? (
        <Input className="h-10 phone:h-11">
          <InputField
            testID="chat-search"
            value={query}
            onChangeText={setQuery}
            placeholder={t("assistant.chats.search")}
            accessibilityLabel={t("assistant.chats.search")}
          />
        </Input>
      ) : null}

      {failed ? (
        <Text testID="chat-error" accessibilityRole="alert" className="text-[13px] text-err">
          {t("assistant.errors.generic")}
        </Text>
      ) : null}

      {conversations.length === 0 ? (
        <Text className="text-[13px] leading-[1.5] text-muted-ink">{t("assistant.chats.empty")}</Text>
      ) : groups.length === 0 ? (
        <Text className="text-[13px] leading-[1.5] text-muted-ink">{t("assistant.chats.searchEmpty")}</Text>
      ) : (
        <ScrollView className="min-h-0 flex-1" contentContainerClassName="gap-3" keyboardShouldPersistTaps="handled">
          {groups.map((group) => (
            <VStack key={group.key} className="gap-1">
              <Text accessibilityRole="header" className="px-1 text-xs font-semibold uppercase text-muted-ink">
                {t(`assistant.chats.groups.${group.key}`)}
              </Text>
              {group.items.map((c) =>
                renaming?.id === c.id ? (
                  <Input key={c.id} className="h-10 phone:h-11">
                    <InputField
                      testID="chat-rename-input"
                      autoFocus
                      selectTextOnFocus
                      value={renaming.value}
                      maxLength={CHAT_TITLE_MAX + 20}
                      accessibilityLabel={t("assistant.chats.renameLabel")}
                      onChangeText={(value: string) => setRenaming({ id: c.id, value })}
                      onSubmitEditing={() => saveRename()}
                      onKeyPress={(e: { nativeEvent?: { key?: string } }) => {
                        if (e.nativeEvent?.key === "Escape") setRenaming(null);
                      }}
                    />
                  </Input>
                ) : (
                  <HStack key={c.id} className="items-center gap-1">
                    <Pressable
                      testID={`chat-row-${c.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: c.id === activeId }}
                      onPress={() => onOpen(c.id)}
                      className={`min-h-[40px] min-w-0 flex-1 flex-row items-center gap-2 rounded-control px-2.5 phone:min-h-[48px] ${
                        c.id === activeId ? "bg-primary-wash" : "data-[hover=true]:bg-neutral-wash"
                      }`}
                    >
                      <Text numberOfLines={1} className="min-w-0 flex-1 text-sm text-ink">
                        {titleOf(c)}
                      </Text>
                      <Text className="text-xs text-muted-ink">{relativeTimeLabel(c.updatedAt, clock, i18n?.language ?? "hu")}</Text>
                    </Pressable>
                    <OverflowMenu
                      label={t("assistant.chats.menu")}
                      items={[
                        { label: t("assistant.chats.rename"), icon: Pencil, onPress: () => setRenaming({ id: c.id, value: c.title ?? "" }) },
                        { label: t("assistant.chats.delete.action"), icon: Trash2, destructive: true, onPress: () => setDeleting(c) },
                      ]}
                    />
                  </HStack>
                ),
              )}
            </VStack>
          ))}
        </ScrollView>
      )}

      <Box className="pt-1">
        <Text className="text-xs leading-[1.4] text-muted-ink">{t("assistant.chats.retention")}</Text>
      </Box>

      <ConfirmDialog
        open={deleting !== null}
        testID="chat-delete-confirm"
        title={t("assistant.chats.delete.title")}
        message={t("assistant.chats.delete.body", { title: deleting ? titleOf(deleting) : "" })}
        confirmLabel={t("assistant.chats.delete.confirm")}
        cancelLabel={t("assistant.chats.delete.cancel")}
        destructive
        icon={Trash2}
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (busy ? undefined : setDeleting(null))}
      />
    </VStack>
  );
}
