// components/webshop/ReviewRow.tsx
// One webshop draft awaiting review: order, buyer, total, reason chips and the
// three actions. "Kiállítás" is disabled while any reason blocks it; the long
// shop / buyer names truncate, every action is a >= 44px tap target.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ReasonChip } from "@/components/webshop/ReasonChip";
import type { ReviewItem } from "@/lib/webshop/review";
import { type } from "@/lib/ui/type";

export type ReviewRowProps = {
  item: ReviewItem;
  canAct: boolean;
  onIssue: (item: ReviewItem) => void;
  onEdit: (item: ReviewItem) => void;
  onDiscard: (item: ReviewItem) => void;
};

function formatTotal(total: string | null, currency: string | null, language: string): string {
  if (total === null) return "";
  const value = Number(total);
  if (!Number.isFinite(value)) return "";
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency: currency ?? "HUF",
      maximumFractionDigits: currency === "HUF" || !currency ? 0 : 2,
    }).format(value);
  } catch {
    return `${value} ${currency ?? ""}`.trim();
  }
}

export function ReviewRow({ item, canAct, onIssue, onEdit, onDiscard }: ReviewRowProps) {
  const { t, i18n } = useTranslation();
  const total = formatTotal(item.orderTotal, item.currency, i18n.language);

  return (
    <Box testID={`webshop-review-${item.id}`} className="gap-3 border-b border-line p-4 last:border-b-0">
      <Box className="flex-row items-start justify-between gap-3">
        <Box className="min-w-0 flex-1">
          <Text numberOfLines={1} className={type.itemTitle}>
            {t("webshop.review.order", { number: item.orderNumber ?? item.id.slice(-6) })}
          </Text>
          <Text numberOfLines={1} className={type.meta}>
            {`${item.shopName} · ${item.buyerName || t("webshop.review.unnamedBuyer")}`}
          </Text>
        </Box>
        <Box className="shrink-0 items-end gap-1">
          <Text className={`${type.itemTitle} ${type.money}`}>{total}</Text>
          {item.paid ? (
            <Box className="rounded-pill bg-ok-wash px-[9px] py-[2px]">
              <Text className="text-xs text-ok">{t("webshop.review.paid")}</Text>
            </Box>
          ) : null}
        </Box>
      </Box>

      {item.reasons.length > 0 ? (
        <Box className="flex-row flex-wrap gap-1.5">
          {item.reasons.map((reason, index) => (
            <ReasonChip key={`${reason.code}-${index}`} reason={reason} />
          ))}
        </Box>
      ) : null}

      {item.blocking ? (
        <Text testID={`webshop-blocked-${item.id}`} className="text-[13px] text-err">
          {t("webshop.review.blockedHint")}
        </Text>
      ) : null}

      {canAct ? (
        <Box className="flex-row flex-wrap gap-2">
          <Button
            testID={`webshop-issue-${item.id}`}
            className="min-h-[44px]"
            isDisabled={item.blocking}
            accessibilityState={{ disabled: item.blocking }}
            onPress={() => onIssue(item)}
          >
            <ButtonText>{t("webshop.review.issue")}</ButtonText>
          </Button>
          <Button testID={`webshop-edit-${item.id}`} variant="secondary" className="min-h-[44px]" onPress={() => onEdit(item)}>
            <ButtonText>{t("webshop.review.edit")}</ButtonText>
          </Button>
          <Button testID={`webshop-discard-${item.id}`} variant="danger" className="min-h-[44px]" onPress={() => onDiscard(item)}>
            <ButtonText>{t("webshop.review.discard")}</ButtonText>
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
