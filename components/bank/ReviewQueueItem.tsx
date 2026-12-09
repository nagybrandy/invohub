// components/bank/ReviewQueueItem.tsx
// One transfer in the review queue: the candidates with reasons + strength, and the
// decisions (confirm, other invoice, partial, split, ignore, skip). A shortfall is a
// partial payment only (owner 2026-12-05): the invoice stays "részben fizetett".
// Viewers get the facts and no mutation controls.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { BankStatusChip } from "@/components/bank/BankStatusChip";
import { IGNORE_REASONS, type IgnoreReason } from "@/lib/bank/input";
import type { BankAllocation, BankCandidate, BankTransactionDetail } from "@/lib/bank/client-types";
import { fromMinor, toMinor } from "@/lib/bank/money";
import {
  defaultApplied,
  formatBankAmount,
  parseAmountInput,
  reasonKey,
  remainingAfter,
  splitTotals,
} from "@/lib/bank/ui";
import { type } from "@/lib/ui/type";

export { IGNORE_REASONS, type IgnoreReason };

export type ReviewQueueItemProps = {
  detail: BankTransactionDetail;
  canWrite: boolean;
  busy: boolean;
  position: { index: number; total: number };
  /** Confirm / partial / split all end up here: one list of allocations. */
  onConfirm: (allocations: BankAllocation[]) => void;
  onReject: (invoiceId: string) => void;
  onIgnore: (reason: IgnoreReason) => void;
  onSkip: () => void;
};

type Panel = { kind: "partial"; invoiceId: string } | { kind: "split" } | { kind: "ignore" } | null;

const WHY_KEYS: Record<string, string> = {
  noInvoiceNumber: "bank.review.why.noInvoiceNumber",
  invoiceNumberTypo: "bank.review.why.invoiceNumberTypo",
  sameAmountSeveralInvoices: "bank.review.why.sameAmount",
  less: "bank.review.why.less",
  more: "bank.review.why.more",
  severalInvoiceNumbers: "bank.review.why.severalInvoiceNumbers",
};

function strengthKey(confidence: string): string {
  if (confidence === "exact") return "bank.strength.exact";
  if (confidence === "high") return "bank.strength.high";
  if (confidence === "medium") return "bank.strength.medium";
  return "bank.strength.low";
}

export function ReviewQueueItem({ detail, canWrite, busy, position, onConfirm, onReject, onIgnore, onSkip }: ReviewQueueItemProps) {
  const { t } = useTranslation();
  const { transaction: tx } = detail;
  const [panel, setPanel] = React.useState<Panel>(null);
  const candidates = detail.candidates.filter((c) => c.decision === "pending");
  const isShortfall = (c: BankCandidate) => (toMinor(tx.amount) ?? 0) < (toMinor(c.invoice.outstanding) ?? 0);

  const confirmOne = (c: BankCandidate) => {
    if (busy) return;
    if (isShortfall(c)) {
      setPanel({ kind: "partial", invoiceId: c.invoice.id });
      return;
    }
    onConfirm([{ invoiceId: c.invoice.id, amount: defaultApplied(tx.amount, c.invoice.outstanding) }]);
  };

  return (
    <Card testID="review-item" className="gap-4 p-5">
      <VStack space="xs">
        <HStack className="items-center justify-between gap-3">
          <Heading className={`min-w-0 flex-1 ${type.sectionTitle}`}>{tx.counterpartyName || t("bank.list.noName")}</Heading>
          <Text className={`shrink-0 ${type.itemTitle} ${type.money}`}>{formatBankAmount(tx.amount, tx.currency)}</Text>
        </HStack>
        <Text className={`break-words ${type.meta}`}>
          {tx.bookingDate}
          {tx.remittanceUnstructured ? ` · ${tx.remittanceUnstructured}` : ""}
        </Text>
        <Text className={type.meta}>{t("bank.review.position", position)}</Text>
        {detail.whyReview.map((code) =>
          WHY_KEYS[code] ? (
            <Text key={code} className="text-[13px] text-warn">
              {t(WHY_KEYS[code])}
            </Text>
          ) : null
        )}
      </VStack>

      <Heading className={type.itemTitle}>{t("bank.review.candidates")}</Heading>
      {candidates.length === 0 ? <Text className={type.meta}>{t("bank.review.noCandidates")}</Text> : null}
      {candidates.map((c) => (
        <CandidateRow
          key={c.matchId}
          candidate={c}
          txAmount={tx.amount}
          shortfall={isShortfall(c)}
          canWrite={canWrite}
          busy={busy}
          onConfirm={() => confirmOne(c)}
          onReject={() => !busy && onReject(c.invoice.id)}
          onPartial={() => setPanel({ kind: "partial", invoiceId: c.invoice.id })}
        />
      ))}

      {canWrite && panel?.kind === "partial" ? (
        <PartialPanel
          key={panel.invoiceId}
          candidate={candidates.find((c) => c.invoice.id === panel.invoiceId)!}
          txAmount={tx.amount}
          busy={busy}
          onSubmit={(amount) => onConfirm([{ invoiceId: panel.invoiceId, amount }])}
          onCancel={() => setPanel(null)}
        />
      ) : null}
      {canWrite && panel?.kind === "split" ? (
        <SplitPanel
          candidates={candidates}
          txAmount={tx.amount}
          currency={tx.currency}
          busy={busy}
          onSubmit={onConfirm}
          onCancel={() => setPanel(null)}
        />
      ) : null}
      {canWrite && panel?.kind === "ignore" ? (
        <IgnorePanel busy={busy} onSubmit={onIgnore} onCancel={() => setPanel(null)} />
      ) : null}

      {!canWrite ? <Text className={type.meta}>{t("bank.readOnly")}</Text> : null}

      <HStack className="flex-wrap items-center gap-2">
        {canWrite && candidates.length >= 2 ? (
          <Button testID="split-open" variant="secondary" size="sm" onPress={() => setPanel({ kind: "split" })}>
            <ButtonText>{t("bank.review.split")}</ButtonText>
          </Button>
        ) : null}
        {canWrite ? (
          <Button testID="ignore-open" variant="secondary" size="sm" onPress={() => setPanel({ kind: "ignore" })}>
            <ButtonText>{t("bank.review.ignore")}</ButtonText>
          </Button>
        ) : null}
        <Button testID="skip" variant="tertiary" size="sm" onPress={onSkip}>
          <ButtonText>{t("bank.review.skip")}</ButtonText>
        </Button>
      </HStack>
    </Card>
  );
}

function CandidateRow({
  candidate: c,
  txAmount,
  shortfall,
  canWrite,
  busy,
  onConfirm,
  onReject,
  onPartial,
}: {
  candidate: BankCandidate;
  txAmount: string;
  shortfall: boolean;
  canWrite: boolean;
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
  onPartial: () => void;
}) {
  const { t } = useTranslation();
  const money = (v: string) => formatBankAmount(v, c.invoice.currency);
  return (
    <Box testID={`candidate-${c.invoice.id}`} className="gap-2 rounded-control border border-line p-3">
      <HStack className="items-start justify-between gap-3">
        <VStack className="min-w-0 flex-1" space="xs">
          <Text className={type.itemTitle}>
            {c.invoice.number} · {c.invoice.clientName}
          </Text>
          <Text className={type.meta}>
            {t("bank.review.outstanding", { amount: money(c.invoice.outstanding) })} ·{" "}
            {t("bank.review.due", { date: c.invoice.dueDate })}
          </Text>
        </VStack>
        <Text className="text-xs font-semibold text-ink">{t(strengthKey(c.confidence))}</Text>
      </HStack>
      <HStack className="flex-wrap gap-1.5">
        {c.reasons.map((code) => {
          const key = reasonKey(code);
          return key ? (
            <Box key={code} className="rounded-full bg-neutral-wash px-2.5 py-1">
              <Text className="text-xs text-ink">{t(key)}</Text>
            </Box>
          ) : null;
        })}
      </HStack>
      {shortfall ? (
        <HStack className="items-center gap-2">
          <BankStatusChip status="needs_review" partial />
          <Text testID={`remains-${c.invoice.id}`} className="text-[13px] font-semibold text-warn">
            {t("bank.review.remainsAfter", { amount: money(remainingAfter(c.invoice.outstanding, txAmount)) })}
          </Text>
        </HStack>
      ) : null}
      {canWrite ? (
        <HStack className="flex-wrap gap-2">
          <Button testID={`confirm-${c.invoice.id}`} size="sm" disabled={busy} onPress={onConfirm}>
            <ButtonText>{shortfall ? t("bank.review.partial") : t("bank.review.confirm")}</ButtonText>
          </Button>
          {!shortfall ? (
            <Button testID={`partial-${c.invoice.id}`} variant="secondary" size="sm" disabled={busy} onPress={onPartial}>
              <ButtonText>{t("bank.review.partial")}</ButtonText>
            </Button>
          ) : null}
          <Button testID={`reject-${c.invoice.id}`} variant="tertiary" size="sm" disabled={busy} onPress={onReject}>
            <ButtonText>{t("bank.review.reject")}</ButtonText>
          </Button>
        </HStack>
      ) : null}
    </Box>
  );
}

function PartialPanel({
  candidate: c,
  txAmount,
  busy,
  onSubmit,
  onCancel,
}: {
  candidate: BankCandidate;
  txAmount: string;
  busy: boolean;
  onSubmit: (amount: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const max = fromMinor(Math.min(toMinor(txAmount) ?? 0, toMinor(c.invoice.outstanding) ?? 0));
  const [raw, setRaw] = React.useState(max);
  const [touched, setTouched] = React.useState(false);
  const parsed = parseAmountInput(raw);
  const valid = parsed !== null && (toMinor(parsed) ?? 0) <= (toMinor(max) ?? 0);
  return (
    <Box testID="partial-panel" className="gap-2 rounded-control bg-wash2 p-3">
      <Heading className={type.itemTitle}>{t("bank.partial.title")}</Heading>
      <Text className={type.meta}>{t("bank.partial.amount")}</Text>
      <Input>
        <InputField
          testID="partial-amount"
          value={raw}
          onChangeText={setRaw}
          inputMode="decimal"
          keyboardType="decimal-pad"
          accessibilityLabel={t("bank.partial.amount")}
        />
      </Input>
      <Text testID="partial-remaining" className="text-[13px] font-semibold text-warn">
        {t("bank.partial.remaining", {
          amount: formatBankAmount(remainingAfter(c.invoice.outstanding, parsed ?? "0"), c.invoice.currency),
        })}
      </Text>
      <Text className={type.meta}>{t("bank.partial.info")}</Text>
      {touched && !valid ? (
        <Text className="text-[13px] text-err">{t("bank.partial.invalid", { max: formatBankAmount(max, c.invoice.currency) })}</Text>
      ) : null}
      <HStack className="gap-2">
        <Button
          testID="partial-submit"
          size="sm"
          disabled={busy}
          onPress={() => {
            setTouched(true);
            if (!busy && valid && parsed) onSubmit(parsed);
          }}
        >
          <ButtonText>{t("bank.partial.submit")}</ButtonText>
        </Button>
        <Button variant="tertiary" size="sm" onPress={onCancel}>
          <ButtonText>{t("common.cancel")}</ButtonText>
        </Button>
      </HStack>
    </Box>
  );
}

function SplitPanel({
  candidates,
  txAmount,
  currency,
  busy,
  onSubmit,
  onCancel,
}: {
  candidates: BankCandidate[];
  txAmount: string;
  currency: string;
  busy: boolean;
  onSubmit: (allocations: BankAllocation[]) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [raw, setRaw] = React.useState<Record<string, string>>({});
  const [touched, setTouched] = React.useState(false);
  const rows = candidates.map((c) => ({ c, amount: parseAmountInput(raw[c.invoice.id] ?? "") }));
  const used = rows.filter((r) => r.amount !== null) as { c: BankCandidate; amount: string }[];
  const totals = splitTotals(txAmount, used.map((r) => r.amount));
  const capped = used.every((r) => (toMinor(r.amount) ?? 0) <= (toMinor(r.c.invoice.outstanding) ?? 0));
  const valid = used.length > 0 && !totals.over && capped;
  return (
    <Box testID="split-panel" className="gap-2 rounded-control bg-wash2 p-3">
      <Heading className={type.itemTitle}>{t("bank.split.title")}</Heading>
      {rows.map(({ c }) => (
        <VStack key={c.invoice.id} space="xs">
          <Text className={type.meta}>
            {t("bank.split.amountFor", { number: c.invoice.number })} ({t("bank.review.outstanding", { amount: formatBankAmount(c.invoice.outstanding, c.invoice.currency) })})
          </Text>
          <Input>
            <InputField
              testID={`split-amount-${c.invoice.id}`}
              value={raw[c.invoice.id] ?? ""}
              onChangeText={(v: string) => setRaw((prev) => ({ ...prev, [c.invoice.id]: v }))}
              inputMode="decimal"
              keyboardType="decimal-pad"
              accessibilityLabel={t("bank.split.amountFor", { number: c.invoice.number })}
            />
          </Input>
        </VStack>
      ))}
      <Text testID="split-allocated" className="text-[13px] font-semibold text-ink">
        {t("bank.split.allocated", {
          allocated: formatBankAmount(totals.allocated, currency),
          total: formatBankAmount(txAmount, currency),
        })}
      </Text>
      <Text className={type.meta}>{t("bank.split.left", { amount: formatBankAmount(totals.left, currency) })}</Text>
      {touched && totals.over ? <Text className="text-[13px] text-err">{t("bank.split.over")}</Text> : null}
      <HStack className="gap-2">
        <Button
          testID="split-submit"
          size="sm"
          disabled={busy}
          onPress={() => {
            setTouched(true);
            if (!busy && valid) onSubmit(used.map((r) => ({ invoiceId: r.c.invoice.id, amount: r.amount })));
          }}
        >
          <ButtonText>{t("bank.split.submit")}</ButtonText>
        </Button>
        <Button variant="tertiary" size="sm" onPress={onCancel}>
          <ButtonText>{t("common.cancel")}</ButtonText>
        </Button>
      </HStack>
    </Box>
  );
}

function IgnorePanel({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean;
  onSubmit: (reason: IgnoreReason) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = React.useState<IgnoreReason>("notInvoice");
  return (
    <Box testID="ignore-panel" className="gap-2 rounded-control bg-wash2 p-3">
      <Heading className={type.itemTitle}>{t("bank.ignoreDialog.title")}</Heading>
      <Text className={type.meta}>{t("bank.ignoreDialog.reasonLabel")}</Text>
      <HStack className="flex-wrap gap-2">
        {IGNORE_REASONS.map((r) => (
          <Button
            key={r}
            testID={`ignore-reason-${r === "notInvoice" ? "notInvoice" : r}`}
            variant={reason === r ? "primary" : "secondary"}
            size="sm"
            accessibilityState={{ selected: reason === r }}
            onPress={() => setReason(r)}
          >
            <ButtonText>{t(`bank.ignoreDialog.${r}`)}</ButtonText>
          </Button>
        ))}
      </HStack>
      <HStack className="gap-2">
        <Button testID="ignore-submit" size="sm" disabled={busy} onPress={() => !busy && onSubmit(reason)}>
          <ButtonText>{t("bank.ignoreDialog.submit")}</ButtonText>
        </Button>
        <Button variant="tertiary" size="sm" onPress={onCancel}>
          <ButtonText>{t("common.cancel")}</ButtonText>
        </Button>
      </HStack>
    </Box>
  );
}
