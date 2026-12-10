// app/(app)/settings/payments.tsx
// Online fizetés: the issuer connects their OWN Stripe account (Stripe
// Connect, Stripe-hosted onboarding) and/or their own Barion shop so their
// customers can pay invoices by card. Owner/admin manage; others see the state read-only (the API enforces
// the same rule).
import * as React from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { BarionSection } from "@/components/payments/BarionSection";
import { SettingsNote, SettingsPage, SettingsSection, SettingsSheet } from "@/components/settings/SettingsSheet";
import { useOnlinePayment } from "@/hooks/useOnlinePayment";
import { onlinePaymentStateKey } from "@/lib/payments/online/status-key";
import { settingsItemKeys } from "@/lib/settings-navigation";
import { type } from "@/lib/ui/type";

export default function PaymentsSettingsScreen() {
  const { t } = useTranslation();
  const keys = settingsItemKeys("payments");
  const params = useLocalSearchParams<{ stripe?: string }>();
  const { status, barion, canManage, loading, error, pending, refetch, connect, setEnabled, saveBarion, setBarionEnabled, disconnectBarion } = useOnlinePayment();

  // Back from Stripe onboarding (?stripe=return|refresh): re-read once, then strip the flag.
  const [returned, setReturned] = React.useState(false);
  React.useEffect(() => {
    if (params.stripe === "return" || params.stripe === "refresh") {
      setReturned(true);
      void refetch();
      router.setParams({ stripe: undefined });
    }
  }, [params.stripe, refetch]);

  const showConnect = status?.configured && canManage && !status.chargesEnabled;

  return (
    <SettingsPage title={t(keys.title)} lead={t(keys.lead)} testID="settings-payments">
      {loading && !status ? (
        <Box testID="payments-skeleton" className="h-40 rounded-card bg-neutral-wash" />
      ) : status ? (
        <SettingsSheet>
          <SettingsSection title={t("onlinePayment.settings.providerTitle")} hint={t("onlinePayment.settings.providerHint")}>
            {returned && !status.chargesEnabled ? (
              <SettingsNote tone="info" testID="payments-returned">{t("onlinePayment.settings.returned")}</SettingsNote>
            ) : null}
            <SettingsNote
              tone={status.active ? "ok" : status.connected && !status.chargesEnabled ? "warn" : "info"}
              testID="payments-state"
            >
              {t(onlinePaymentStateKey(status))}
            </SettingsNote>

            {showConnect ? (
              <Button
                testID="payments-connect"
                className="self-start"
                disabled={pending === "connect"}
                onPress={() => void connect()}
              >
                {pending === "connect" ? <ButtonSpinner /> : null}
                <ButtonText>{t(status.connected ? "onlinePayment.settings.continueSetup" : "onlinePayment.settings.connect")}</ButtonText>
              </Button>
            ) : null}

            {status.connected && status.chargesEnabled ? (
              <HStack className="items-center justify-between gap-3">
                <Text className={type.body}>{t("onlinePayment.settings.switchLabel")}</Text>
                <Switch
                  testID="payments-enabled"
                  accessibilityLabel={t("onlinePayment.settings.switchLabel")}
                  value={status.enabled}
                  disabled={!canManage || pending === "toggle"}
                  onValueChange={(next) => void setEnabled(next)}
                />
              </HStack>
            ) : null}

            {!canManage ? <Text className={type.meta}>{t("onlinePayment.settings.readOnly")}</Text> : null}
            {error ? (
              <SettingsNote tone="err" testID="payments-error">{t("onlinePayment.settings.error")}</SettingsNote>
            ) : null}
          </SettingsSection>

          {barion ? (
            <BarionSection
              barion={barion}
              canManage={canManage}
              busy={pending === "barion"}
              onSave={saveBarion}
              onToggle={(next) => void setBarionEnabled(next)}
              onDisconnect={() => void disconnectBarion()}
            />
          ) : null}

          <SettingsSection title={t("onlinePayment.settings.feesTitle")}>
            <Text className={type.body}>{t("onlinePayment.settings.feesBody")}</Text>
          </SettingsSection>
        </SettingsSheet>
      ) : error ? (
        <SettingsNote tone="err" testID="payments-error">{t("onlinePayment.settings.error")}</SettingsNote>
      ) : null}
    </SettingsPage>
  );
}
