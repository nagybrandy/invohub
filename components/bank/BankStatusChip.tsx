// components/bank/BankStatusChip.tsx
// Status is never colour alone: icon + text. `partial` / `overpaid` are the
// extra states a confirmed or queued transfer can carry.
import { AlertTriangle, Check, CircleSlash, Clock, EyeOff, Zap } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import type { TxStatus } from "@/lib/bank/client-types";
import { useIconColors } from "@/lib/theme/icon-colors";

export type BankStatusChipProps = {
  status: TxStatus;
  /** A shortfall: the invoice stays "részben fizetett". */
  partial?: boolean;
  overpaid?: boolean;
};

const STATUS: Record<TxStatus, { key: string; icon: LucideIcon; tone: string }> = {
  auto_confirmed: { key: "bank.status.autoConfirmed", icon: Zap, tone: "bg-ok-wash text-ok" },
  confirmed: { key: "bank.status.confirmed", icon: Check, tone: "bg-ok-wash text-ok" },
  needs_review: { key: "bank.status.needsReview", icon: Clock, tone: "bg-warn-wash text-warn" },
  unmatched: { key: "bank.status.unmatched", icon: CircleSlash, tone: "bg-neutral-wash text-muted-ink" },
  ignored: { key: "bank.status.ignored", icon: EyeOff, tone: "bg-neutral-wash text-muted-ink" },
};

export function BankStatusChip({ status, partial = false, overpaid = false }: BankStatusChipProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const def = partial
    ? { key: "bank.status.partial", icon: AlertTriangle, tone: "bg-warn-wash text-warn" }
    : overpaid
      ? { key: "bank.status.overpaid", icon: AlertTriangle, tone: "bg-warn-wash text-warn" }
      : STATUS[status];
  const Icon = def.icon;
  const [bg, fg] = def.tone.split(" ");
  return (
    <Box testID="bank-status-chip" className={`flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1 ${bg}`}>
      <Icon size={12} color={icons.muted} />
      <Text className={`text-xs font-semibold ${fg}`}>{t(def.key)}</Text>
    </Box>
  );
}
