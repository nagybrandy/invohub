// components/payments/BarionSection.tsx
// Settings > Online fizetés › Barion: connect the issuer's own Barion shop
// (POSKey + wallet e-mail), switch it on/off, disconnect. The POSKey field is
// write-only: once saved it is never shown or sent back.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/layout/FormField";
import { SettingsNote, SettingsSection } from "@/components/settings/SettingsSheet";
import type { BarionStatus } from "@/lib/payments/online/barion-account";
import { type } from "@/lib/ui/type";

type Props = {
  barion: BarionStatus;
  canManage: boolean;
  busy: boolean;
  onSave: (posKey: string, payee: string) => Promise<"posKey" | "payee" | null>;
  onToggle: (enabled: boolean) => void;
  onDisconnect: () => void;
};

export function BarionSection({ barion, canManage, busy, onSave, onToggle, onDisconnect }: Props) {
  const { t } = useTranslation();
  const [posKey, setPosKey] = React.useState("");
  const [payee, setPayee] = React.useState("");
  const [invalid, setInvalid] = React.useState<"posKey" | "payee" | null>(null);

  async function save() {
    const bad = await onSave(posKey, payee);
    setInvalid(bad);
    if (!bad) setPosKey("");
  }

  return (
    <SettingsSection title={t("onlinePayment.settings.barionTitle")} hint={t("onlinePayment.settings.barionHint")} testID="barion-section">
      {!barion.configured ? (
        <SettingsNote tone="info" testID="barion-not-configured">{t("onlinePayment.settings.barionNotConfigured")}</SettingsNote>
      ) : barion.connected ? (
        <>
          <SettingsNote tone={barion.enabled ? "ok" : "info"} testID="barion-connected">
            {t("onlinePayment.settings.barionConnected", { payee: barion.payee })}
          </SettingsNote>
          <HStack className="items-center justify-between gap-3">
            <Text className={type.body}>{t("onlinePayment.settings.barionSwitch")}</Text>
            <Switch
              testID="barion-enabled"
              accessibilityLabel={t("onlinePayment.settings.barionSwitch")}
              value={barion.enabled}
              disabled={!canManage || busy}
              onValueChange={(next) => onToggle(next)}
            />
          </HStack>
          {canManage ? (
            <Button testID="barion-disconnect" variant="outline" className="self-start" disabled={busy} onPress={onDisconnect}>
              <ButtonText>{t("onlinePayment.settings.barionDisconnect")}</ButtonText>
            </Button>
          ) : null}
        </>
      ) : canManage ? (
        <>
          <FormField label={t("onlinePayment.settings.barionPosKey")} error={invalid === "posKey" ? t("onlinePayment.settings.barionInvalidPosKey") : undefined}>
            <Input>
              <InputField
                testID="barion-poskey"
                accessibilityLabel={t("onlinePayment.settings.barionPosKey")}
                value={posKey}
                onChangeText={setPosKey}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={64}
              />
            </Input>
          </FormField>
          <FormField label={t("onlinePayment.settings.barionPayee")} error={invalid === "payee" ? t("onlinePayment.settings.barionInvalidPayee") : undefined}>
            <Input>
              <InputField
                testID="barion-payee"
                accessibilityLabel={t("onlinePayment.settings.barionPayee")}
                value={payee}
                onChangeText={setPayee}
                autoCapitalize="none"
                keyboardType="email-address"
                maxLength={254}
              />
            </Input>
          </FormField>
          <Button testID="barion-save" className="self-start" disabled={busy || !posKey.trim() || !payee.trim()} onPress={() => void save()}>
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{t("onlinePayment.settings.barionSave")}</ButtonText>
          </Button>
        </>
      ) : (
        <Text className={type.meta}>{t("onlinePayment.settings.readOnly")}</Text>
      )}
      {barion.configured ? <Text className={type.meta}>{t("onlinePayment.settings.barionFees")}</Text> : null}
    </SettingsSection>
  );
}
