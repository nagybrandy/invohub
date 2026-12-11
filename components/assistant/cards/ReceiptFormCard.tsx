// The form the SERVER attaches when create_receipt has neither a total nor items (spec
// 2026-12-07 §2, kind "receipt"). Pressing the button posts the values to POST
// /api/assistant/form, which validates again (same module) and answers with the usual
// confirm card: nothing is issued until the user confirms THAT. Same states as the other
// form cards: live, answered (read-only summary), superseded.
import * as React from "react";
import { Plus, Receipt, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useKeptState } from "@/components/assistant/KeptState";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { Chips } from "@/components/assistant/cards/FormChips";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { ReceiptFormCardData, ReceiptFormLine, ReceiptFormValues } from "@/lib/assistant/cards";
import { parseFormNumber, type FormError } from "@/lib/assistant/forms/invoice-form";
import { receiptFormGross, RECEIPT_FORM_MAX_LINES, validateReceiptForm } from "@/lib/assistant/forms/receipt-form";
import { formatCurrency } from "@/lib/invoices/calculations";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import type { InvoiceCurrency } from "@/lib/invoices/types";
import { VAT_RATES } from "@/lib/invoices/vat";
import { focusElement } from "@/lib/ui/focus-element";
import { useIconColors } from "@/lib/theme/icon-colors";

export type ReceiptFormCardMode = "live" | "answered" | "superseded";

export type ReceiptFormCardProps = {
  card: ReceiptFormCardData;
  mode: ReceiptFormCardMode;
  /** What was submitted (answered state). */
  submittedValues?: ReceiptFormValues;
  /** A submit is on the way: inputs and the button are disabled. */
  busy?: boolean;
  /** Errors the server returned (422), shown under the same fields. */
  serverErrors?: FormError[] | null;
  onSubmit: (values: ReceiptFormValues) => void;
  /** A submit failed validation and no text field could take focus: bring the card's top into view. */
  onInvalid?: () => void;
  /** Where the live form keeps its edits (KeptState), so a dock toggle does not lose them. */
  keepPrefix?: string;
};

const ID = "assistant-receipt-form-";

type Row = { key: number; description: string; quantity: string; unit: string; unitPrice: string; vatRate: number | null };

const numText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
/** Blank -> null; text that is not a number -> NaN (the validator reports it as invalid). */
const textNum = (s: string): number | null => (s.trim() === "" ? null : (parseFormNumber(s) ?? Number.NaN));

let rowKey = 0;
const toRow = (l: ReceiptFormLine): Row => ({ key: ++rowKey, description: l.description, quantity: numText(l.quantity), unit: l.unit, unitPrice: numText(l.unitPrice), vatRate: l.vatRate });
const emptyLine: ReceiptFormLine = { description: "", quantity: 1, unit: "db", unitPrice: null, vatRate: null };

/** Error path -> the testID of its text field. */
function fieldId(path: string): string {
  const row = /^lineItems\[(\d+)\]\.(\w+)$/.exec(path);
  if (row) return `${ID}line-${row[1]}-${row[2]}`;
  return path === "totalAmount" ? `${ID}total` : `${ID}${path}`;
}

export function ReceiptFormCard(props: ReceiptFormCardProps) {
  const { card, mode, submittedValues } = props;
  const { t } = useTranslation();
  const icons = useIconColors();
  const keep = props.keepPrefix ?? `form:${card.formId}`;
  const [cancelled, setCancelled] = useKeptState(`${keep}:cancelled`, false);

  if (mode === "answered") {
    const v = submittedValues ?? card.values;
    const gross = receiptFormGross(v);
    return (
      <VStack className="gap-2 rounded-card border border-line bg-surface p-3.5" testID={`${ID}summary`}>
        <CardHeader icon={Receipt} title={t("assistant.form.summaryTitle")} meta={t("assistant.form.receiptTitle")} tone="neutral" />
        {gross !== null ? <Text className="text-sm font-semibold text-ink">{formatCurrency(gross, v.currency as InvoiceCurrency)}</Text> : null}
        {v.mode === "lines" ? <Text className="text-[13px] text-muted-ink">{t("assistant.form.summaryLines", { count: v.lineItems.length })}</Text> : null}
      </VStack>
    );
  }
  if (mode === "superseded" || cancelled) {
    return (
      <Box className="rounded-card border border-line bg-neutral-wash px-3.5 py-2.5" testID={`${ID}superseded`}>
        <Text className="text-[13px] text-muted-ink">
          {t("assistant.form.receiptTitle")} · {t("assistant.form.notSent")}
        </Text>
      </Box>
    );
  }
  return <LiveForm {...props} keepPrefix={keep} icons={icons} onCancel={() => setCancelled(true)} />;
}

function LiveForm({ card, busy = false, serverErrors, onSubmit, onInvalid, onCancel, icons, keepPrefix: keep = `form:${card.formId}` }: ReceiptFormCardProps & { onCancel: () => void; icons: ReturnType<typeof useIconColors> }) {
  const { t } = useTranslation();
  const [formMode, setFormMode] = useKeptState<ReceiptFormValues["mode"]>(`${keep}:formMode`, card.values.mode);
  const [rows, setRows] = useKeptState<Row[]>(`${keep}:rows`, () => (card.values.lineItems.length > 0 ? card.values.lineItems : [emptyLine]).map(toRow));
  const [total, setTotal] = useKeptState(`${keep}:total`, numText(card.values.totalAmount));
  // Asked only when the server put the key on the card (VAT-registered company).
  const askVatRate = "vatRate" in card.values;
  const [totalVat, setTotalVat] = useKeptState<number | null>(`${keep}:totalVat`, card.values.vatRate ?? null);
  const [method, setMethod] = useKeptState(`${keep}:method`, card.values.paymentMethod);
  const [currency, setCurrency] = useKeptState(`${keep}:currency`, card.values.currency);
  const [clientName, setClientName] = useKeptState(`${keep}:clientName`, card.values.clientName ?? "");
  // Errors appear on the first submit press, then follow the fields live.
  const [attempted, setAttempted] = useKeptState(`${keep}:attempted`, false);
  const inputs = React.useRef<Record<string, unknown>>({});

  const values: ReceiptFormValues = React.useMemo(
    () => ({
      mode: formMode,
      // Only the active mode is sent; the other one's entries stay in the card for toggling back.
      lineItems: formMode === "lines" ? rows.map((r) => ({ description: r.description, quantity: textNum(r.quantity), unit: r.unit, unitPrice: textNum(r.unitPrice), vatRate: r.vatRate })) : [],
      totalAmount: formMode === "total" ? textNum(total) : null,
      ...(formMode === "total" && askVatRate ? { vatRate: totalVat } : {}),
      paymentMethod: method,
      currency,
      ...(clientName.trim() ? { clientName: clientName.trim() } : {}),
    }),
    [formMode, rows, total, totalVat, askVatRate, method, currency, clientName],
  );
  const localErrors = React.useMemo(() => (attempted ? validateReceiptForm(values) : []), [attempted, values]);
  // Server errors stay until the user edits anything.
  // A remount (dock toggle) must not bring back server errors the user already edited away.
  const [serverShown, setServerShown] = useKeptState<FormError[]>(`${keep}:serverShown`, serverErrors ?? []);
  const serverKey = JSON.stringify(serverErrors ?? []);
  const [serverSeen, setServerSeen] = useKeptState(`${keep}:serverSeen`, serverKey);
  React.useEffect(() => {
    if (serverKey === serverSeen) return;
    setServerSeen(serverKey);
    setServerShown(serverErrors ?? []);
  }, [serverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const errors = [...localErrors, ...serverShown.filter((s) => !localErrors.some((l) => l.path === s.path))];
  const touch = () => serverShown.length > 0 && setServerShown([]);

  const err = (path: string) => errors.find((e) => e.path === path);
  const ErrorLine = ({ path }: { path: string }) => {
    const e = err(path);
    return e ? (
      <Text className="text-xs text-err" testID={`assistant-form-error-${path}`} accessibilityLiveRegion="polite">
        {t(`assistant.form.errors.${e.code}`, { defaultValue: t("assistant.form.errors.invalid") })}
      </Text>
    ) : null;
  };

  const lock = busy;
  const patchRow = (key: number, patch: Partial<Row>) => {
    touch();
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const gross = receiptFormGross(values);

  function submit() {
    if (lock) return;
    setAttempted(true);
    const found = validateReceiptForm(values);
    if (found.length > 0) {
      // Focus the first invalid text field (chips have no text caret; the alert row covers them).
      const first = found.map((e) => inputs.current[fieldId(e.path)]).find(Boolean);
      if (first) focusElement(first);
      else onInvalid?.();
      return;
    }
    onSubmit({ ...values, lineItems: values.lineItems.map((l) => ({ ...l, description: l.description.trim() })) });
  }

  const field = (id: string, label: string, value: string, onChange: (v: string) => void, extra: Record<string, unknown> = {}) => (
    <VStack className="gap-1" key={id}>
      <Text className="text-[13px] text-muted-ink">{label}</Text>
      <Input className="h-11" isInvalid={errors.some((e) => fieldId(e.path) === id)}>
        <InputField ref={(node: unknown) => { inputs.current[id] = node; }} value={value} onChangeText={onChange} editable={!lock} accessibilityLabel={label} testID={id} {...extra} />
      </Input>
    </VStack>
  );

  const vatOptions = VAT_RATES.map((r) => ({ value: String(r), label: `${r}%` }));
  const generalError = err("");

  return (
    <VStack className="gap-3 rounded-card border border-line bg-surface p-3.5" testID={`${ID}card`} accessibilityLabel={t("assistant.form.receiptTitle")}>
      <CardHeader icon={Receipt} title={t("assistant.form.receiptTitle")} />
      {errors.length > 0 ? (
        <Notice tone="err" accessibilityRole="alert" testID={`${ID}alert`}>
          {generalError ? t("assistant.form.receiptFailed") : t("assistant.form.alertTitle")}
        </Notice>
      ) : null}

      <VStack className="gap-2">
        <Text className="text-[13px] font-semibold text-muted-ink">{t("assistant.form.receipt.mode")}</Text>
        <Chips
          options={[
            { value: "total", label: t("assistant.form.receipt.modeTotal") },
            { value: "lines", label: t("assistant.form.receipt.modeLines") },
          ]}
          value={formMode}
          onChange={(v) => { touch(); setFormMode(v); }}
          label={t("assistant.form.receipt.mode")}
          testPrefix={`${ID}mode`}
          disabled={lock}
        />
      </VStack>

      {formMode === "total" ? (
        <VStack className="gap-1">
          {field(`${ID}total`, t("assistant.form.receipt.totalAmount"), total, (v) => { touch(); setTotal(v); }, { keyboardType: "decimal-pad" })}
          <ErrorLine path="totalAmount" />
          {askVatRate ? (
            <VStack className="gap-1">
              <Text className="text-[13px] text-muted-ink">{t("assistant.form.lines.vat")}</Text>
              <Chips
                options={vatOptions}
                value={totalVat === null ? null : String(totalVat)}
                onChange={(v) => { touch(); setTotalVat(Number(v)); }}
                label={t("assistant.form.lines.vat")}
                testPrefix={`${ID}total-vat`}
                disabled={lock}
              />
              <ErrorLine path="vatRate" />
            </VStack>
          ) : null}
        </VStack>
      ) : (
        <VStack className="gap-2.5">
          <Text className="text-[13px] font-semibold text-muted-ink">{t("assistant.form.lines.title")}</Text>
          <Text className="text-xs text-muted-ink">{t("assistant.form.receipt.netNote")}</Text>
          <ErrorLine path="lineItems" />
          {rows.map((r, i) => (
            <VStack key={r.key} className="gap-2 rounded-control border border-line p-2.5">
              <HStack className="items-center justify-between">
                <Text className="text-xs font-semibold text-muted-ink">{t("assistant.form.lines.item", { n: i + 1 })}</Text>
                {rows.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("assistant.form.lines.remove")}
                    disabled={lock}
                    testID={`${ID}remove-line-${i}`}
                    onPress={() => {
                      touch();
                      setRows((prev) => prev.filter((x) => x.key !== r.key));
                    }}
                    className="h-10 w-10 phone:h-11 phone:w-11 items-center justify-center"
                  >
                    <Trash2 size={16} color={icons.muted} />
                  </Pressable>
                ) : null}
              </HStack>
              {field(`${ID}line-${i}-description`, t("assistant.form.lines.description"), r.description, (v) => patchRow(r.key, { description: v }))}
              <ErrorLine path={`lineItems[${i}].description`} />
              <HStack className="gap-2">
                <VStack className="min-w-0 flex-1">
                  {field(`${ID}line-${i}-quantity`, t("assistant.form.lines.quantity"), r.quantity, (v) => patchRow(r.key, { quantity: v }), { keyboardType: "decimal-pad" })}
                  <ErrorLine path={`lineItems[${i}].quantity`} />
                </VStack>
                <VStack className="min-w-0 flex-1">
                  {field(`${ID}line-${i}-unit`, t("assistant.form.lines.unit"), r.unit, (v) => patchRow(r.key, { unit: v }))}
                  <ErrorLine path={`lineItems[${i}].unit`} />
                </VStack>
              </HStack>
              {field(`${ID}line-${i}-unitPrice`, t("assistant.form.lines.unitPrice"), r.unitPrice, (v) => patchRow(r.key, { unitPrice: v }), { keyboardType: "decimal-pad" })}
              <ErrorLine path={`lineItems[${i}].unitPrice`} />
              <Text className="text-[13px] text-muted-ink">{t("assistant.form.lines.vat")}</Text>
              <Chips
                options={vatOptions}
                value={r.vatRate === null ? null : String(r.vatRate)}
                onChange={(v) => patchRow(r.key, { vatRate: Number(v) })}
                label={t("assistant.form.lines.vat")}
                testPrefix={`${ID}line-${i}-vat`}
                disabled={lock}
              />
              <ErrorLine path={`lineItems[${i}].vatRate`} />
            </VStack>
          ))}
          {rows.length < RECEIPT_FORM_MAX_LINES ? (
            <Button
              variant="secondary"
              size="md"
              className="self-start phone:h-11"
              isDisabled={lock}
              accessibilityLabel={t("assistant.form.lines.add")}
              testID={`${ID}add-line`}
              onPress={() => {
                touch();
                // The previous row's VAT rate is the likely next one; the user still sees and can change it.
                setRows((prev) => [...prev, toRow({ ...emptyLine, vatRate: prev[prev.length - 1]?.vatRate ?? null })]);
              }}
            >
              <Plus size={16} color={icons.primary} />
              <ButtonText>{t("assistant.form.lines.add")}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      )}

      {gross !== null && formMode === "lines" ? (
        <Text className="text-sm font-semibold text-ink" testID={`${ID}gross`}>
          {t("assistant.form.receipt.grossPreview", { amount: formatCurrency(gross, currency as InvoiceCurrency) })}
        </Text>
      ) : null}

      <VStack className="gap-2">
        <Text className="text-[13px] text-muted-ink">{t("assistant.form.paymentMethod.label")}</Text>
        <Chips
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`assistant.form.paymentMethod.${m}`) }))}
          value={method}
          onChange={(v) => { touch(); setMethod(v); }}
          label={t("assistant.form.paymentMethod.label")}
          testPrefix={`${ID}method`}
          disabled={lock}
        />
        <ErrorLine path="paymentMethod" />
        <Text className="text-[13px] text-muted-ink">{t("assistant.form.currency")}</Text>
        <Chips
          options={card.options.currencies.map((c) => ({ value: c, label: c }))}
          value={currency}
          onChange={(v) => { touch(); setCurrency(v); }}
          label={t("assistant.form.currency")}
          testPrefix={`${ID}currency`}
          disabled={lock}
        />
        <ErrorLine path="currency" />
        {field(`${ID}clientName`, t("assistant.form.receipt.clientName"), clientName, (v) => { touch(); setClientName(v); })}
        <ErrorLine path="clientName" />
      </VStack>

      <HStack className="gap-2">
        <Button size="md" className="flex-1 phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.receiptSubmit")} testID={`${ID}submit`} onPress={submit}>
          <ButtonText>{t(busy ? "assistant.form.submitting" : "assistant.form.receiptSubmit")}</ButtonText>
        </Button>
        <Button variant="secondary" size="md" className="phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.cancel")} testID={`${ID}cancel`} onPress={onCancel}>
          <ButtonText>{t("assistant.form.cancel")}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
}
