// components/assistant/AiConsentCard.tsx
// Shown in the assistant dialog until the person agrees that their messages, files and the
// account data the assistant reads may be sent to the external AI provider (App Store
// guideline 5.1.2(i)). Nothing is sent before "Elfogadom". Copy: assistant.consent.*
// (NEEDS SIGN-OFF: privacy).
import * as React from "react";
import { Linking } from "react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { getAuthBaseUrl } from "@/lib/auth-url";

export type AiConsentCardProps = {
  onAgree: () => Promise<void>;
  onDecline: () => void;
};

export function AiConsentCard({ onAgree, onDecline }: AiConsentCardProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  async function agree() {
    setBusy(true);
    setFailed(false);
    try {
      await onAgree();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box testID="assistant-consent" className="gap-3 p-5">
      <Heading className="font-heading text-[18px] font-semibold text-ink">{t("assistant.consent.title")}</Heading>
      <Text className="text-[14px] text-ink">{t("assistant.consent.body")}</Text>
      <Box className="gap-1">
        <Text className="text-[14px] text-ink">• {t("assistant.consent.what")}</Text>
        <Text className="text-[14px] text-ink">• {t("assistant.consent.who")}</Text>
        <Text className="text-[14px] text-ink">• {t("assistant.consent.training")}</Text>
        <Text className="text-[14px] text-ink">• {t("assistant.consent.withdraw")}</Text>
      </Box>
      <Pressable
        testID="assistant-consent-privacy"
        accessibilityRole="link"
        className="min-h-11 justify-center self-start"
        onPress={() => void Linking.openURL(`${getAuthBaseUrl()}/adatkezeles`)}
      >
        <Text className="text-[14px] font-semibold text-primary-ink underline">{t("assistant.consent.privacyLink")}</Text>
      </Pressable>
      {failed ? (
        <Text accessibilityRole="alert" className="text-[14px] text-destructive">
          {t("assistant.consent.failed")}
        </Text>
      ) : null}
      <Box className="flex-row flex-wrap gap-2">
        <Button testID="assistant-consent-agree" onPress={() => void agree()} isDisabled={busy} className="min-h-11">
          <ButtonText>{t("assistant.consent.agree")}</ButtonText>
        </Button>
        <Button testID="assistant-consent-decline" variant="secondary" onPress={onDecline} isDisabled={busy} className="min-h-11">
          <ButtonText>{t("assistant.consent.decline")}</ButtonText>
        </Button>
      </Box>
    </Box>
  );
}
