// components/help/HelpLink.tsx
// The contextual "?" button for PageHeader actions: deep-links to the help
// video of the current screen, derived from each video's appRoute. Renders
// nothing when no live video covers the route.
import { router, usePathname } from "expo-router";
import { CircleHelp } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable } from "@/components/ui/pressable";
import { findHelpForRoute, pickText } from "@/lib/help";
import { resolveHelpLocale } from "@/lib/help/text";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";

export function HelpLink() {
  const { t, i18n } = useTranslation();
  const pathname = usePathname();
  const icons = useIconColors();
  const video = findHelpForRoute(pathname);
  if (!video) return null;
  const title = pickText(video.title, resolveHelpLocale(i18n?.language));
  return (
    <Pressable
      testID="help-link"
      accessibilityRole="link"
      accessibilityLabel={t("help.linkLabel", { title })}
      onPress={() => router.push(routes.helpVideo(video.slug))}
      className="h-11 w-11 items-center justify-center rounded-control border border-line-strong bg-surface data-[hover=true]:bg-neutral-wash"
    >
      <CircleHelp size={20} color={icons.muted} />
    </Pressable>
  );
}
