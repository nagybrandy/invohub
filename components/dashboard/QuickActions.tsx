// components/dashboard/QuickActions.tsx
// Főoldal "Gyors műveletek" (owner feedback 2026-12-08: the page did not say what can be done
// on it): four tiles straight to the most common create / import screens. They wrap: four in a
// row on desktop, two per row on a phone (min 150 px each).
import type { Href } from "expo-router";
import { FilePlus2, Landmark, Receipt, UserPlus, type LucideIcon } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type QuickAction = { key: "newInvoice" | "newReceipt" | "newClient" | "bank"; href: Href; icon: LucideIcon };

export const QUICK_ACTIONS: QuickAction[] = [
  { key: "newInvoice", href: routes.newInvoice, icon: FilePlus2 },
  { key: "newReceipt", href: routes.newReceipt, icon: Receipt },
  { key: "newClient", href: routes.newClient, icon: UserPlus },
  { key: "bank", href: routes.bankStatement, icon: Landmark },
];

const FOCUS_RING = "web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary";

export function QuickActions({ onOpen }: { onOpen: (href: Href) => void }) {
  const { t } = useTranslation();
  const icons = useIconColors();
  return (
    <VStack space="sm">
      <Heading className={type.sectionTitle}>{t("home.quick.title")}</Heading>
      <HStack testID="dashboard-quick-actions" className="flex-row flex-wrap gap-3">
        {QUICK_ACTIONS.map(({ key, href, icon: Icon }) => (
          <Pressable
            key={key}
            testID={`dashboard-quick-${key}`}
            accessibilityRole="link"
            accessibilityLabel={t(`home.quick.${key}`)}
            onPress={() => onOpen(href)}
            className={`min-h-[64px] min-w-[150px] flex-1 flex-row items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card data-[hover=true]:border-primary-line data-[hover=true]:bg-primary-wash ${FOCUS_RING}`}
          >
            <Box className="h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-wash">
              <Icon size={18} color={icons.primary} />
            </Box>
            <VStack className="min-w-0 flex-1">
              <Text numberOfLines={2} className="text-sm font-semibold text-ink">
                {t(`home.quick.${key}`)}
              </Text>
              <Text numberOfLines={1} className="text-xs text-muted-ink phone:hidden">
                {t(`home.quick.${key}Desc`)}
              </Text>
            </VStack>
          </Pressable>
        ))}
      </HStack>
    </VStack>
  );
}
