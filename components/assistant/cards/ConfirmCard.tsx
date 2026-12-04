// components/assistant/cards/ConfirmCard.tsx
// The confirmation step for an irreversible action the assistant PREPARED.
// It states exactly what will happen (number, partner, total, recipient, NAV)
// and only the primary button runs it, by calling the confirm endpoint; nothing
// the user types in the chat can. Storno uses the danger style.
import { useTranslation } from "react-i18next";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { ConfirmCardData } from "@/lib/assistant/cards";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceCurrency } from "@/lib/invoices/types";

export type ConfirmCardStatus = "idle" | "busy" | "done" | "cancelled" | "error";

export type ConfirmCardProps = {
  card: ConfirmCardData;
  status: ConfirmCardStatus;
  /** The service's summary after success (invoice number, NAV outcome, …). */
  result?: Record<string, unknown> | null;
  errorCode?: string;
  onConfirm: (pendingId: string) => void;
  onCancel: (pendingId: string) => void;
};

function Row({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <HStack className="items-start justify-between gap-3" testID={testID}>
      <Text className="text-xs text-muted-ink">{label}</Text>
      <Text className="min-w-0 flex-shrink text-right text-sm text-ink">{value}</Text>
    </HStack>
  );
}

export function ConfirmCard({ card, status, result, errorCode, onConfirm, onCancel }: ConfirmCardProps) {
  const { t } = useTranslation();
  const s = card.summary;
  const money = (n: number) => formatCurrency(n, (s.currency ?? "HUF") as InvoiceCurrency);
  const busy = status === "busy";
  const finished = status === "done" || status === "cancelled" || status === "error";

  return (
    <VStack className="gap-2 rounded-card border border-line bg-surface p-3" testID={`assistant-confirm-card-${card.pendingId}`}>
      <Text className="text-xs font-semibold text-muted-ink">{t(`assistant.confirm.title.${card.action}`)}</Text>

      {s.clientName ? <Row label={t("assistant.confirm.partner")} value={s.clientName} /> : null}
      {s.number ? <Row label={t("assistant.confirm.number")} value={s.number} /> : null}
      {s.gross !== undefined ? <Row label={t("assistant.confirm.total")} value={money(s.gross)} /> : null}
      {s.paidAmount !== undefined ? <Row label={t("assistant.confirm.paidAmount")} value={money(s.paidAmount)} /> : null}
      {s.dueDate ? <Row label={t("assistant.confirm.due")} value={s.dueDate} /> : null}
      {s.recipients && s.recipients.length > 0 ? (
        <Row label={t("assistant.confirm.recipient")} value={s.recipients.join(", ")} />
      ) : null}
      <Text className="text-xs text-muted-ink">
        {s.willSubmitToNav
          ? t("assistant.confirm.nav.submit", { mode: s.navMode ?? "" })
          : t("assistant.confirm.nav.none")}
      </Text>

      {status === "done" ? (
        <Text className="text-sm font-semibold text-ok" testID="assistant-confirm-done">
          {t(`assistant.confirm.done.${card.action}`, {
            number: String(result?.invoiceNumber ?? result?.receiptNumber ?? s.number ?? ""),
            nav: result?.nav ? t(`assistant.confirm.navResult.${String(result.nav)}`, { defaultValue: String(result.nav) }) : "",
          })}
        </Text>
      ) : null}
      {status === "cancelled" ? <Text className="text-sm text-muted-ink">{t("assistant.confirm.cancelled")}</Text> : null}
      {status === "error" ? (
        <Text className="text-sm text-destructive" testID="assistant-confirm-error">
          {t(`assistant.confirm.errors.${errorCode ?? "generic"}`, { defaultValue: t("assistant.confirm.errors.generic") })}
        </Text>
      ) : null}

      {finished ? null : (
        <HStack className="flex-wrap items-center gap-2 pt-1">
          <Button
            size="sm"
            variant={card.action === "storno" ? "dangerSolid" : "primary"}
            isDisabled={busy}
            accessibilityLabel={t(`assistant.confirm.primary.${card.action}`)}
            testID="assistant-confirm-primary"
            onPress={busy ? undefined : () => onConfirm(card.pendingId)}
          >
            <ButtonText>{t(`assistant.confirm.primary.${card.action}`)}</ButtonText>
          </Button>
          <Button
            size="sm"
            variant="tertiary"
            isDisabled={busy}
            accessibilityLabel={t("assistant.confirm.cancel")}
            testID="assistant-confirm-cancel"
            onPress={busy ? undefined : () => onCancel(card.pendingId)}
          >
            <ButtonText>{t("assistant.confirm.cancel")}</ButtonText>
          </Button>
        </HStack>
      )}
    </VStack>
  );
}
