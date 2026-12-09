// components/assistant/cards/LinkCard.tsx
// A refusal or hand-off: the assistant does not do this in chat (API keys,
// account deletion) and points at the settings screen. No card state, nothing pending.
import { ExternalLink } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button, ButtonText } from "@/components/ui/button";
import { VStack } from "@/components/ui/vstack";
import type { LinkCardData } from "@/lib/assistant/cards";
import { useIconColors } from "@/lib/theme/icon-colors";

export function LinkCard({ card, onOpen }: { card: LinkCardData; onOpen: (route: string) => void }) {
  const { t } = useTranslation();
  const icons = useIconColors();
  return (
    <VStack testID="assistant-link-card" className="items-start">
      <Button
        variant="secondary"
        size="md"
        className="phone:h-11"
        accessibilityLabel={t("assistant.refuse.openSettings")}
        testID="assistant-link-open"
        onPress={() => onOpen(card.route)}
      >
        <ExternalLink size={16} color={icons.primary} />
        <ButtonText>{t("assistant.refuse.openSettings")}</ButtonText>
      </Button>
    </VStack>
  );
}
