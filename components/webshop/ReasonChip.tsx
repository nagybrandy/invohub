// components/webshop/ReasonChip.tsx
// One review-reason chip (spec §4): red when it blocks "Kiállítás", amber when
// the user only has to confirm. Copy comes from webshop.reason.<code>.chip.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import type { ReviewReason } from "@/lib/webshop/types";

export function ReasonChip({ reason }: { reason: ReviewReason }) {
  const { t } = useTranslation();
  return (
    <Box
      testID={`reason-chip-${reason.code}`}
      className={`max-w-full self-start rounded-pill px-[9px] py-[2px] ${reason.blocking ? "bg-err-wash" : "bg-warn-wash"}`}
    >
      <Text numberOfLines={1} className={`text-xs ${reason.blocking ? "text-err" : "text-warn"}`}>
        {t(`webshop.reason.${reason.code}.chip`)}
      </Text>
    </Box>
  );
}
