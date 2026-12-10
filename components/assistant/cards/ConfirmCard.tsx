// components/assistant/cards/ConfirmCard.tsx
// The confirmation step for an action the assistant PREPARED. It states exactly
// what will happen (number, partner, total, recipient, NAV, or old -> new for
// every changed setting) and only the primary button runs it, by calling the
// confirm endpoint; nothing the user types in the chat can. Storno and
// high-risk settings changes (bank account, tax, numbering, identity, NAV mode,
// compliance look, notifications off) use the danger style and a warning line.
import * as React from "react";
import {
  Bell,
  CircleCheck,
  FileText,
  FileX,
  Image as ImageIcon,
  Mail,
  Palette,
  Receipt,
  Send,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  type LucideIcon,
} from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { ChangeRow } from "@/components/assistant/cards/ChangeRow";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { ConfirmAction, ConfirmCardData } from "@/lib/assistant/cards";
import { fieldLabelKey, valueLabel } from "@/lib/assistant/field-labels";
import { formatDateOnly } from "@/lib/dates/format";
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

const ICONS: Record<ConfirmAction, LucideIcon> = {
  issue: FileText,
  send: Send,
  storno: FileX,
  paid: CircleCheck,
  receipt: Receipt,
  look: Palette,
  logo: ImageIcon,
  logoRemove: Trash2,
  settings: SlidersHorizontal,
  partner: UserPlus,
  emailTemplate: Mail,
};

// Actions whose primary button reads "Mentés".
const PRIMARY_KEY: Partial<Record<ConfirmAction, string>> = {
  look: "save",
  settings: "save",
  emailTemplate: "save",
};
const primaryKey = (a: ConfirmAction) => PRIMARY_KEY[a] ?? a;

function Row({ label, value, strong, testID }: { label: string; value: string; strong?: boolean; testID?: string }) {
  return (
    <HStack className="items-start justify-between gap-3" testID={testID}>
      <Text className="text-[13px] text-muted-ink">{label}</Text>
      <Text className={`min-w-0 flex-shrink text-right text-sm tabular-nums text-ink ${strong ? "font-semibold" : ""}`}>{value}</Text>
    </HStack>
  );
}

export function ConfirmCard({ card, status, result, errorCode, onConfirm, onCancel }: ConfirmCardProps) {
  const { t } = useTranslation();
  const s = card.summary;
  const risks = s.risks ?? [];
  const danger = card.action === "storno" || risks.length > 0;
  const money = (n: number) => formatCurrency(n, (s.currency ?? "HUF") as InvoiceCurrency);

  // F13: an idle card whose time ran out flips to the error state by itself.
  const [expired, setExpired] = React.useState(() => new Date(card.expiresAt).getTime() <= Date.now());
  React.useEffect(() => {
    if (status !== "idle" || expired) return;
    const ms = new Date(card.expiresAt).getTime() - Date.now();
    if (ms <= 0) {
      setExpired(true);
      return;
    }
    const timer = setTimeout(() => setExpired(true), Math.min(ms, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [status, expired, card.expiresAt]);

  const effective: ConfirmCardStatus = status === "idle" && expired ? "error" : status;
  const code = status === "idle" && expired ? "expired" : errorCode;
  const busy = effective === "busy";
  const finished = effective === "done" || effective === "cancelled" || effective === "error";
  const fieldValueText = (field: string, value: string) => {
    const label = valueLabel(field, value);
    return !label ? value : "raw" in label ? label.raw : t(label.key, label.options);
  };
  const translateMode = (mode: string) => t(`assistant.confirm.navMode.${mode}`, { defaultValue: mode });

  const doneText = () => {
    if (card.action === "logo" && result && result.modeChanged === false) return t("assistant.confirm.done.logoModeKept");
    return t(`assistant.confirm.done.${card.action}`, {
      number: String(result?.invoiceNumber ?? result?.receiptNumber ?? s.number ?? ""),
      nav: result?.nav ? t(`assistant.confirm.navResult.${String(result.nav)}`, { defaultValue: String(result.nav) }) : "",
      count: Number(result?.changed ?? s.changes?.length ?? 0),
      name: String(result?.name ?? ""),
    });
  };

  return (
    <VStack
      accessibilityState={busy ? { busy: true } : undefined}
      className={`gap-2.5 rounded-card border bg-surface p-3.5 ${danger ? "border-err-line" : "border-line"}`}
      testID={`assistant-confirm-card-${card.pendingId}`}
    >
      <CardHeader
        icon={ICONS[card.action]}
        title={t(`assistant.confirm.title.${card.action}`)}
        meta={effective === "idle" || busy ? t("assistant.confirm.expires") : undefined}
        tone={danger ? "danger" : "default"}
      />
      {s.clientName ? <Row label={t("assistant.confirm.partner")} value={s.clientName} strong={card.action === "partner"} /> : null}
      {s.number ? <Row label={t("assistant.confirm.number")} value={s.number} /> : null}
      {s.gross !== undefined ? <Row label={t("assistant.confirm.total")} value={money(s.gross)} strong /> : null}
      {s.paidAmount !== undefined ? <Row label={t("assistant.confirm.paidAmount")} value={money(s.paidAmount)} strong /> : null}
      {s.dueDate ? <Row label={t("assistant.confirm.due")} value={formatDateOnly(s.dueDate)} /> : null}
      {s.paidAt ? <Row label={t("assistant.confirm.paidAt")} value={formatDateOnly(s.paidAt)} /> : null}
      {s.paymentMethod ? (
        <Row label={t("assistant.confirm.paymentMethod")} value={t(`assistant.confirm.method.${s.paymentMethod}`, { defaultValue: s.paymentMethod })} />
      ) : null}
      {s.vatRate !== undefined ? <Row label={t("assistant.form.lines.vat")} value={`${s.vatRate}%`} testID="assistant-confirm-vat" /> : null}
      {(s.lines ?? []).length > 0 ? (
        <Box testID="assistant-confirm-lines" className="gap-1">
          <Text className="text-[13px] text-muted-ink">{t("assistant.confirm.items")}</Text>
          {(s.lines ?? []).map((l, i) => (
            <Text key={i} className="text-sm tabular-nums text-ink">
              {`${l.description} · ${l.quantity} × ${money(l.unitPrice)} · ${l.vatRate}%`}
            </Text>
          ))}
        </Box>
      ) : null}
      {s.recipients && s.recipients.length > 0 ? <Row label={t("assistant.confirm.recipient")} value={s.recipients.join(", ")} /> : null}
      {(s.fields ?? []).map((f) => (
        <Row key={f.field} label={t(fieldLabelKey(f.field))} value={fieldValueText(f.field, f.value)} strong={f.field === "name"} testID={`assistant-field-${f.field}`} />
      ))}
      {s.attachment ? (
        <Row
          label={t("assistant.fields.file")}
          value={`${s.attachment.mime.replace("image/", "").replace("svg+xml", "svg").toUpperCase()} · ${Math.max(1, Math.round(s.attachment.size / 1024))} KB`}
        />
      ) : null}
      {(s.changes ?? []).length > 0 ? (
        <Box>
          {(s.changes ?? []).map((c) => (
            <ChangeRow key={c.field} change={c} />
          ))}
        </Box>
      ) : null}

      {s.willSubmitToNav === undefined ? null : s.willSubmitToNav ? (
        <Notice tone="info">{t("assistant.confirm.nav.submit", { mode: translateMode(s.navMode ?? "") })}</Notice>
      ) : (
        <Notice tone="neutral">{t("assistant.confirm.nav.none")}</Notice>
      )}
      {card.action === "storno" ? <Notice tone="err">{t("assistant.confirm.stornoWarning")}</Notice> : null}
      {risks.map((risk) => (
        <Notice key={risk} tone="err" testID={`assistant-risk-${risk}`}>
          {t(`assistant.risk.${risk}`)}
        </Notice>
      ))}
      {card.action === "look" ? <Notice tone="neutral">{t("assistant.look.issuedUnchanged")}</Notice> : null}
      {card.action === "settings" ? <Notice tone="neutral">{t("assistant.settings.appliesToNew")}</Notice> : null}
      {card.action === "logo" && s.attachment?.svg ? <Notice tone="warn">{t("settings.pdfScreen.logoSvgNote")}</Notice> : null}
      {s.registry?.status === "match" ? <Notice tone="info">{t("assistant.partner.registry.match")}</Notice> : null}
      {s.registry?.status === "mismatch" ? (
        <Notice tone="warn">{t("assistant.partner.registry.mismatch", { name: s.registry.officialName ?? "" })}</Notice>
      ) : null}

      {effective === "done" ? (
        <Notice tone="ok" testID="assistant-confirm-done" accessibilityLiveRegion="polite" focusOnMount>
          {doneText()}
        </Notice>
      ) : null}
      {effective === "cancelled" ? (
        <Notice tone="neutral" testID="assistant-confirm-cancelled" accessibilityLiveRegion="polite" focusOnMount>
          {t("assistant.confirm.cancelled")}
        </Notice>
      ) : null}
      {effective === "error" ? (
        <Notice tone="err" testID="assistant-confirm-error" accessibilityRole="alert" focusOnMount>
          {t(`assistant.confirm.errors.${code ?? "generic"}`, { defaultValue: t("assistant.confirm.errors.generic") })}
        </Notice>
      ) : null}

      {finished ? null : (
        <HStack className="items-center gap-2 pt-0.5 phone:flex-col phone:items-stretch" testID="assistant-confirm-buttons">
          <Button
            size="md"
            variant={danger ? "dangerSolid" : "primary"}
            isDisabled={busy}
            className="phone:h-11 phone:w-full"
            accessibilityLabel={t(`assistant.confirm.primary.${primaryKey(card.action)}`)}
            accessibilityHint={t("assistant.confirm.a11yHint", {
              partner: s.clientName ?? t(`assistant.confirm.title.${card.action}`),
              amount: s.gross !== undefined ? money(s.gross) : "",
            })}
            testID="assistant-confirm-primary"
            onPress={busy ? undefined : () => onConfirm(card.pendingId)}
          >
            <ButtonText>{t(`assistant.confirm.primary.${primaryKey(card.action)}`)}</ButtonText>
          </Button>
          <Button
            size="md"
            variant="tertiary"
            isDisabled={busy}
            className="phone:h-11 phone:w-full"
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

// Re-exported for tests of the label helper's wiring.
export { valueLabel };
