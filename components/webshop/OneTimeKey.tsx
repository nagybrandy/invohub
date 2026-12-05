// components/webshop/OneTimeKey.tsx
// The API key pair, shown exactly once after create / rotate (spec §10.1).
// The secret lives only in this component's props; it is never persisted.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { CopyableCredential } from "@/components/settings/CopyableCredential";
import { SettingsNote } from "@/components/settings/SettingsSheet";
import { type } from "@/lib/ui/type";

export type OneTimeKeyProps = {
  title: string;
  publicKey: string;
  secretKey: string;
  /** True once the shop's first ping arrived (step 3). */
  connected?: boolean;
  /** Shows the "can / cannot" list (create flow). */
  showScopes?: boolean;
  onDone: () => void;
};

export function OneTimeKey({ title, publicKey, secretKey, connected, showScopes, onDone }: OneTimeKeyProps) {
  const { t } = useTranslation();
  return (
    <Box testID="webshop-one-time-key" className="gap-4 rounded-card border border-primary-line bg-primary-wash p-4">
      <Text className={`${type.itemTitle} text-primary-ink`}>{title}</Text>
      <SettingsNote tone="warn" testID="webshop-secret-once">
        {t("webshop.connect.secretOnce")}
      </SettingsNote>
      <CopyableCredential label={t("webshop.connect.publicKeyLabel")} value={publicKey} />
      <CopyableCredential label={t("webshop.connect.secretKeyLabel")} value={secretKey} hint={t("webshop.connect.pasteHint")} />
      {showScopes ? (
        <Box className="gap-3 sm:flex-row" testID="webshop-scope-list">
          <Box className="min-w-0 flex-1 gap-1">
            <Text className="text-[13px] font-semibold text-ink">{t("webshop.connect.canTitle")}</Text>
            <Text className={type.meta}>{`• ${t("webshop.connect.can1")}`}</Text>
          </Box>
          <Box className="min-w-0 flex-1 gap-1">
            <Text className="text-[13px] font-semibold text-ink">{t("webshop.connect.cannotTitle")}</Text>
            <Text className={type.meta}>{`• ${t("webshop.connect.cannot1")}`}</Text>
            <Text className={type.meta}>{`• ${t("webshop.connect.cannot2")}`}</Text>
            <Text className={type.meta}>{`• ${t("webshop.connect.cannot3")}`}</Text>
          </Box>
        </Box>
      ) : null}
      {connected !== undefined ? (
        <Text testID="webshop-connect-wait" className={`text-sm ${connected ? "text-ok" : "text-muted-ink"}`}>
          {connected ? t("webshop.connect.connected") : t("webshop.connect.waiting")}
        </Text>
      ) : null}
      <Box className="flex-row">
        <Button testID="webshop-key-done" variant="secondary" className="min-h-[44px]" onPress={onDone}>
          <ButtonText>{t("webshop.connect.done")}</ButtonText>
        </Button>
      </Box>
    </Box>
  );
}
