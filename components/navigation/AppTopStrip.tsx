// components/navigation/AppTopStrip.tsx
// The 56px top bar (SPEC §5.2): the assistant prompt field on the left (only when the
// assistant is on for this user: no placeholder otherwise), then the global search field and
// the bell on the right. No page title, breadcrumb (they live in PageHeader), collapse toggle
// (moved into the sidebar head), language, theme or avatar (moved to Settings and the sidebar
// account menu). Left = ask, right = find: search stays deterministic and free, and keeps
// working when the assistant is off.
// On Főoldal the prompt field is left out: the page's own "Mit szeretnél csinálni?" card is the
// assistant entry there, and two AI inputs one above the other compete (owner feedback 2026-12-08).
// The AI field is a tinted pill and the search a neutral outlined field, so the two read apart.
import { usePathname } from "expo-router";
import { useAssistantHost } from "@/components/assistant/AssistantHost";
import { AssistantTopBarField } from "@/components/assistant/AssistantTopBarField";
import { GlobalSearchField } from "@/components/navigation/GlobalSearchField";
import { NotificationBell } from "@/components/navigation/NotificationBell";
import { Box } from "@/components/ui/box";

export type AppTopStripProps = {
  unreadCount: number;
  onOpenNotifications: () => void;
  notificationsOpen?: boolean;
};

const HOME_PATHS = new Set(["/dashboard"]);

export function AppTopStrip({ unreadCount, onOpenNotifications, notificationsOpen = false }: AppTopStripProps) {
  const host = useAssistantHost();
  const pathname = usePathname();
  const showPrompt = !!host?.available && !HOME_PATHS.has(pathname ?? "");
  return (
    // z-10: popovers anchored in the bar must paint above the page content
    // (every RN-Web View is its own stacking context).
    <Box
      testID="app-topstrip"
      className="relative z-10 h-14 flex-row items-center justify-end gap-2 border-b border-line bg-surface px-5"
    >
      {showPrompt && host ? (
        <AssistantTopBarField
          recent={host.recent}
          onAsk={host.ask}
          onSecret={host.askSecret}
          onOpenChat={host.openChat}
          onNewChat={host.newChat}
          onAllChats={host.showAllChats}
        />
      ) : null}
      <GlobalSearchField variant="desktop" />
      <NotificationBell unreadCount={unreadCount} onPress={onOpenNotifications} expanded={notificationsOpen} />
    </Box>
  );
}
