// components/webshop/ConnectionCard.tsx
// One connected webshop: status chip, last order, month counters, masked key,
// scope chip and (owner/admin only) rotate / disconnect.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { ConnectionDisplayStatus } from "@/lib/webshop/connection-status";
import type { ConnectionView } from "@/lib/webshop/connections";
import { type } from "@/lib/ui/type";

const STATUS_TONE: Record<ConnectionDisplayStatus, { chip: string; text: string }> = {
  active: { chip: "bg-ok-wash", text: "text-ok" },
  testMode: { chip: "bg-warn-wash", text: "text-warn" },
  authError: { chip: "bg-err-wash", text: "text-err" },
  stale: { chip: "bg-neutral-wash", text: "text-muted-ink" },
  pending: { chip: "bg-primary-wash", text: "text-primary-ink" },
  disabled: { chip: "bg-neutral-wash", text: "text-muted-ink" },
};

export type ConnectionCardProps = {
  connection: ConnectionView;
  canManage: boolean;
  onRotate: (connection: ConnectionView) => void;
  onDisconnect: (connection: ConnectionView) => void;
};

export function ConnectionCard({ connection, canManage, onRotate, onDisconnect }: ConnectionCardProps) {
  const { t, i18n } = useTranslation();
  const tone = STATUS_TONE[connection.displayStatus];
  const disabled = connection.displayStatus === "disabled";
  // Shopify connections have no InvoHub key: nothing to replace.
  const isShopify = connection.platform === "shopify";
  const lastOrder = connection.lastOrderAt
    ? t("webshop.card.lastOrder", { date: new Date(connection.lastOrderAt).toLocaleDateString(i18n.language) })
    : t("webshop.card.noOrderYet");

  return (
    <Box testID={`webshop-connection-${connection.id}`} className="gap-3 rounded-control border border-line p-3.5">
      <Box className="flex-row items-start justify-between gap-2">
        <Box className="min-w-0 flex-1">
          <Text numberOfLines={1} className={type.itemTitle}>
            {connection.name}
          </Text>
          <Text numberOfLines={1} className={type.meta}>
            {connection.shopUrl}
          </Text>
        </Box>
        <Box testID={`webshop-status-${connection.displayStatus}`} className={`shrink-0 rounded-pill px-[9px] py-[2px] ${tone.chip}`}>
          <Text className={`text-xs ${tone.text}`}>{t(`webshop.status.${connection.displayStatus}`)}</Text>
        </Box>
      </Box>

      <Box className="gap-1">
        <Text className={type.meta}>{lastOrder}</Text>
        <Text className={type.meta}>
          {t("webshop.card.month", {
            received: connection.counters.received,
            drafts: connection.counters.drafts,
            finalized: connection.counters.finalized,
          })}
        </Text>
      </Box>

      <Box className="flex-row flex-wrap items-center gap-2">
        {connection.maskedKey ? (
          <Text selectable className="font-mono text-xs text-muted-ink">
            {connection.maskedKey}
          </Text>
        ) : null}
        <Box className="rounded-pill bg-neutral-wash px-[9px] py-[2px]">
          <Text className="text-xs text-muted-ink">{t(isShopify ? "webshop.shopify.cardScope" : "webshop.card.scope")}</Text>
        </Box>
      </Box>

      {canManage && !disabled ? (
        <Box className="flex-row flex-wrap gap-2">
          {isShopify ? null : (
            <Button
              testID={`webshop-rotate-${connection.id}`}
              variant="secondary"
              className="min-h-[44px]"
              onPress={() => onRotate(connection)}
            >
              <ButtonText>{t("webshop.card.rotate")}</ButtonText>
            </Button>
          )}
          <Button
            testID={`webshop-disconnect-${connection.id}`}
            variant="danger"
            className="min-h-[44px]"
            onPress={() => onDisconnect(connection)}
          >
            <ButtonText>{t("webshop.card.disconnect")}</ButtonText>
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
