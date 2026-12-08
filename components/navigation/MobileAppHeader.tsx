// components/navigation/MobileAppHeader.tsx
// Phone top bar (SPEC §5.3, tokens.md §6.11): the account button on the left
// (opens the account menu as a bottom sheet), a search icon and the bell on
// the right. Tapping the search icon turns the whole bar into a full-width
// search field with a close button. No logo, no title. When the assistant is on, a 44 px prompt
// pill sits between the account button and the search icon: it opens the shared assistant
// dialog by the resume rule, and while a conversation is in progress it shows that chat's
// title and a dot (plan §4.2, AsstLauncherMobile). No floating button on phones.
import * as React from "react";
import { Search, Sparkles } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useAssistantHost } from "@/components/assistant/AssistantHost";
import { GlobalSearchField } from "@/components/navigation/GlobalSearchField";
import { NotificationBell } from "@/components/navigation/NotificationBell";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { useIconColors } from "@/lib/theme/icon-colors";

export type MobileAppHeaderProps = {
  /** The account button (AccountMenu variant="header"). */
  accountMenu: React.ReactNode;
  unreadCount: number;
  onOpenNotifications: () => void;
  notificationsOpen?: boolean;
};

export function MobileAppHeader({
  accountMenu,
  unreadCount,
  onOpenNotifications,
  notificationsOpen = false,
}: MobileAppHeaderProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const host = useAssistantHost();
  const assistantOn = host?.available === true;
  const inProgress = assistantOn && host.current != null;
  const inProgressTitle = host?.current?.title || t("assistant.launcher.inProgress");

  return (
    <Box
      testID="mobile-app-header"
      className="relative z-10 h-14 flex-row items-center gap-2 border-b border-line bg-surface px-3"
    >
      {searchOpen ? (
        <GlobalSearchField variant="phone" autoFocus onClose={() => setSearchOpen(false)} />
      ) : (
        <>
          <Box className={assistantOn ? "items-start" : "min-w-0 flex-1 items-start"}>{accountMenu}</Box>
          {assistantOn ? (
            // A button, not an input: typing in a 56 px header with the keyboard open is cramped.
            <Pressable
              testID="mobile-assistant-pill"
              onPress={() => host.resume()}
              accessibilityRole="button"
              accessibilityLabel={
                inProgress ? t("assistant.launcher.resumeLabel", { title: inProgressTitle }) : t("assistant.topbar.label")
              }
              className="h-11 min-w-0 flex-1 flex-row items-center gap-2 rounded-full border border-primary-line bg-surface px-3 data-[hover=true]:border-primary"
            >
              <Sparkles size={16} color={icons.primary} />
              <Text numberOfLines={1} className={`min-w-0 flex-1 text-sm ${inProgress ? "font-medium text-ink" : "text-muted-ink"}`}>
                {inProgress ? inProgressTitle : t("assistant.topbar.placeholder")}
              </Text>
              {inProgress ? (
                <Box
                  testID="mobile-assistant-pill-dot"
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  className="h-2 w-2 rounded-full bg-primary"
                />
              ) : null}
            </Pressable>
          ) : null}
          <Pressable
            testID="mobile-search-button"
            onPress={() => setSearchOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t("shell.search.open")}
            className="h-10 w-10 items-center justify-center rounded-control data-[hover=true]:bg-neutral-wash"
          >
            <Search size={20} color={icons.foreground} />
          </Pressable>
          <NotificationBell
            unreadCount={unreadCount}
            onPress={onOpenNotifications}
            expanded={notificationsOpen}
            testID="mobile-notification-bell"
          />
        </>
      )}
    </Box>
  );
}
