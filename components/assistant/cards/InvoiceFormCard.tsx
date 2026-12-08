// components/assistant/cards/InvoiceFormCard.tsx
// The form the SERVER attaches when create_invoice_draft needs more facts
// (spec 2026-12-07 §2). Values are prefill only; pressing "Piszkozat mentése"
// posts them to POST /api/assistant/form, which validates again (same module),
// checks ownership and creates a DRAFT. Three states: live (editable, the latest
// unanswered form), answered (read-only summary) and superseded (collapsed).
import * as React from "react";
import { FileText, Plus, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useKeptState } from "@/components/assistant/KeptState";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { TAM_ACTIVITIES, type TamActivityId } from "@/lib/invoices/vat-choices";
import type { FormCardData, FormPartner, InvoiceFormLine, InvoiceFormValues, VatCode } from "@/lib/assistant/cards";
import {
  INVOICE_FORM_MAX_LINES,
  parseFormNumber,
  formBuyerHasTaxNumber,
  validateInvoiceForm,
  type FormError,
} from "@/lib/assistant/forms/invoice-form";
import { formatDateOnly } from "@/lib/dates/format";
import { focusElement } from "@/lib/ui/focus-element";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import { useIconColors } from "@/lib/theme/icon-colors";

export type InvoiceFormCardMode = "live" | "answered" | "superseded";

export type InvoiceFormCardProps = {
  card: FormCardData;
  mode: InvoiceFormCardMode;
  /** What was submitted (answered state). */
  submittedValues?: InvoiceFormValues;
  /** A submit is on the way: inputs and the button are disabled. */
  busy?: boolean;
  /** Errors the server returned (422), shown under the same fields. */
  serverErrors?: FormError[] | null;
  onSubmit: (values: InvoiceFormValues) => void;
  onOpenSettings?: () => void;
  /** A submit failed validation and no text field could take focus (e.g. only the VAT chips are wrong): bring the card's top into view. */
  onInvalid?: () => void;
  /** Where the edits are kept across a remount (docking moves the dialog in the tree). Default: per formId. */
  keepPrefix?: string;
};

type Row = { key: number; description: string; quantity: string; unit: string; unitPrice: string; vat: VatCode | null; tamActivity?: TamActivityId };

const numText = (n: number | null) => (n === null || n === undefined ? "" : String(n));
/** Blank -> null; text that is not a number -> NaN (the validator reports it as invalid). */
const textNum = (s: string): number | null => (s.trim() === "" ? null : (parseFormNumber(s) ?? Number.NaN));

/** Error path -> the testID of its text field. */
function fieldId(path: string): string {
  const row = /^lineItems\[(\d+)\]\.(\w+)$/.exec(path);
  if (row) return `assistant-form-line-${row[1]}-${row[2]}`;
  if (path.startsWith("partner.")) return `assistant-form-partner-${path.slice(8)}`;
  return `assistant-form-${path}`;
}

let rowKey = 0;
const toRow = (l: InvoiceFormLine): Row => ({ key: rowKey++, description: l.description, quantity: numText(l.quantity), unit: l.unit, unitPrice: numText(l.unitPrice), vat: l.vat, ...(l.tamActivity ? { tamActivity: l.tamActivity } : {}) });

function Chips<T extends string>({ options, value, onChange, label, testPrefix, disabled }: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  testPrefix: string;
  disabled: boolean;
}) {
  return (
    <HStack className="flex-wrap gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            testID={`${testPrefix}-${o.value}`}
            onPress={() => onChange(o.value)}
            className={`min-h-[40px] phone:min-h-[44px] justify-center rounded-control border px-3 ${selected ? "border-primary bg-primary-wash" : "border-line bg-surface"}`}
          >
            <Text className={`text-[13px] ${selected ? "font-semibold text-primary-ink" : "text-ink"}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </HStack>
  );
}

export function InvoiceFormCard(props: InvoiceFormCardProps) {
  const { card, mode, submittedValues } = props;
  const { t } = useTranslation();
  const icons = useIconColors();
  const keep = props.keepPrefix ?? `form:${card.formId}`;
  const [cancelled, setCancelled] = useKeptState(`${keep}:cancelled`, false);

  if (mode === "answered") {
    const v = submittedValues ?? card.values;
    const name = v.partner.mode === "saved" || v.partner.mode === "new" ? v.partner.name : "";
    return (
      <VStack className="gap-2 rounded-card border border-line bg-surface p-3.5" testID="assistant-form-summary">
        <CardHeader icon={FileText} title={t("assistant.form.summaryTitle")} meta={t(`assistant.form.docType.${card.documentType}`)} tone="neutral" />
        {name ? <Text className="text-sm font-semibold text-ink">{name}</Text> : null}
        <Text className="text-[13px] text-muted-ink">
          {t("assistant.form.summaryLines", { count: v.lineItems.length })} · {v.currency} · {formatDateOnly(v.dueDate)}
        </Text>
      </VStack>
    );
  }
  if (mode === "superseded" || cancelled) {
    return (
      <Box className="rounded-card border border-line bg-neutral-wash px-3.5 py-2.5" testID="assistant-form-superseded">
        <Text className="text-[13px] text-muted-ink">
          {t("assistant.form.title")} · {t("assistant.form.notSent")}
        </Text>
      </Box>
    );
  }
  return <LiveForm {...props} keepPrefix={keep} icons={icons} onCancel={() => setCancelled(true)} />;
}

function LiveForm({ card, busy = false, serverErrors, onSubmit, onOpenSettings, onInvalid, onCancel, icons, keepPrefix: keep = `form:${card.formId}` }: InvoiceFormCardProps & { onCancel: () => void; icons: ReturnType<typeof useIconColors> }) {
  const { t } = useTranslation();
  const [partner, setPartner] = useKeptState<FormPartner>(`${keep}:partner`, card.values.partner);
  const [rows, setRows] = useKeptState<Row[]>(`${keep}:rows`, () => card.values.lineItems.map(toRow));
  const [issueDate, setIssueDate] = useKeptState(`${keep}:issueDate`, card.values.issueDate);
  const [dueDate, setDueDate] = useKeptState(`${keep}:dueDate`, card.values.dueDate);
  const [method, setMethod] = useKeptState(`${keep}:method`, card.values.paymentMethod);
  const [currency, setCurrency] = useKeptState(`${keep}:currency`, card.values.currency);
  // Errors appear on the first submit press, then follow the fields live.
  const [attempted, setAttempted] = useKeptState(`${keep}:attempted`, false);
  const inputs = React.useRef<Record<string, unknown>>({});

  const values: InvoiceFormValues = React.useMemo(
    () => ({
      partner,
      lineItems: rows.map((r) => ({ description: r.description, quantity: textNum(r.quantity), unit: r.unit, unitPrice: textNum(r.unitPrice), vat: r.vat, ...(r.vat === "TAM" && r.tamActivity ? { tamActivity: r.tamActivity } : {}) })),
      issueDate: issueDate.trim(),
      dueDate: dueDate.trim(),
      paymentMethod: method,
      currency,
    }),
    [partner, rows, issueDate, dueDate, method, currency],
  );
  const localErrors = React.useMemo(() => (attempted ? validateInvoiceForm(values, card.options) : []), [attempted, values, card.options]);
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
  const patchPartner = (patch: Record<string, string>) => {
    touch();
    setPartner((p) => (p.mode === "new" ? { ...p, ...patch } : p));
  };

  function submit() {
    if (lock) return;
    setAttempted(true);
    const found = validateInvoiceForm(values, card.options);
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

  // Reverse charge only for a buyer with a tax number: hidden while a new buyer has none
  // (a saved buyer's record is checked by the server). A line that already holds it keeps it visible.
  const noBuyerTaxNumber = formBuyerHasTaxNumber(partner) === false;
  const vatOptionsFor = (current: VatCode | null) =>
    card.options.vat
      .filter((c) => c !== "FAD" || !noBuyerTaxNumber || current === "FAD")
      .map((c) => ({ value: c, label: t(`assistant.form.vat.${c}`) }));
  const tamOptions = TAM_ACTIVITIES.map((a) => ({ value: a.id, label: t(`assistant.form.tamActivity.${a.id}`) }));
  const hasErrors = errors.length > 0;

  return (
    <VStack className="gap-3 rounded-card border border-line bg-surface p-3.5" testID="assistant-form-card" accessibilityLabel={t("assistant.form.title")}>
      <CardHeader icon={FileText} title={t(card.mode === "update" ? "assistant.form.titleUpdate" : "assistant.form.title")} meta={t(`assistant.form.docType.${card.documentType}`)} />
      {hasErrors ? (
        <Notice tone="err" accessibilityRole="alert" testID="assistant-form-alert">
          {err("") ? t("assistant.form.failed") : t("assistant.form.alertTitle")}
        </Notice>
      ) : null}

      <ErrorLine path="draft" />

      {/* Buyer */}
      <VStack className="gap-2">
        <Text className="text-[13px] font-semibold text-muted-ink">{t("assistant.form.partner.label")}</Text>
        {partner.mode === "saved" ? (
          <HStack className="items-center gap-2 rounded-control border border-line bg-neutral-wash px-3 py-2">
            <VStack className="min-w-0 flex-1">
              <Text className="text-sm font-semibold text-ink">{partner.name}</Text>
              {partner.detail ? <Text className="text-xs text-muted-ink">{partner.detail}</Text> : null}
            </VStack>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("assistant.form.partner.change")}
              disabled={lock}
              testID="assistant-form-partner-change"
              onPress={() => setPartner({ mode: "new", clientType: "private", name: "", country: "HU" })}
              className="min-h-[40px] phone:min-h-[44px] justify-center px-2"
            >
              <Text className="text-[13px] font-semibold text-primary">{t("assistant.form.partner.change")}</Text>
            </Pressable>
          </HStack>
        ) : null}
        {partner.mode === "candidates" ? (
          <VStack className="gap-1.5">
            <Text className="text-[13px] text-muted-ink">{t("assistant.form.partner.pick")}</Text>
            {partner.options.map((o) => (
              <Pressable
                key={o.id}
                accessibilityRole="radio"
                accessibilityLabel={o.label}
                accessibilityState={{ selected: false, disabled: lock }}
                disabled={lock}
                testID={`assistant-form-partner-option-${o.id}`}
                onPress={() => {
                  touch();
                  setPartner({ mode: "saved", clientId: o.id, name: o.label, ...(o.detail ? { detail: o.detail } : {}) });
                }}
                className="min-h-[48px] justify-center rounded-control border border-line px-3 py-1.5"
              >
                <Text className="text-sm font-semibold text-ink">{o.label}</Text>
                {o.detail ? <Text className="text-xs text-muted-ink">{o.detail}</Text> : null}
              </Pressable>
            ))}
          </VStack>
        ) : null}
        {partner.mode === "new" ? (
          <VStack className="gap-2">
            <Chips
              options={[
                { value: "private" as const, label: t("assistant.form.partner.private") },
                { value: "company" as const, label: t("assistant.form.partner.company") },
              ]}
              value={partner.clientType}
              onChange={(v) => {
                touch();
                setPartner((p) => (p.mode === "new" ? { ...p, clientType: v } : p));
              }}
              label={t("assistant.form.partner.newTitle")}
              testPrefix="assistant-form-partner-type"
              disabled={lock}
            />
            {field("assistant-form-partner-name", t("assistant.form.partner.name"), partner.name, (v) => patchPartner({ name: v }))}
            <ErrorLine path="partner.name" />
            {partner.clientType === "company" ? (
              <>
                {field("assistant-form-partner-country", t("assistant.form.partner.country"), partner.country ?? "HU", (v) => patchPartner({ country: v.toUpperCase().slice(0, 2) }), { autoCapitalize: "characters", maxLength: 2 })}
                {(partner.country ?? "HU").toUpperCase() === "HU" ? (
                  <>
                    {field("assistant-form-partner-taxNumber", t("assistant.form.partner.taxNumber"), partner.taxNumber ?? "", (v) => patchPartner({ taxNumber: v }), {
                      placeholder: t("assistant.form.partner.taxNumberHint"),
                      keyboardType: "numbers-and-punctuation",
                    })}
                    <ErrorLine path="partner.taxNumber" />
                  </>
                ) : (
                  <>
                    {field("assistant-form-partner-euVatNumber", t("assistant.form.partner.euVatNumber"), partner.euVatNumber ?? "", (v) => patchPartner({ euVatNumber: v.toUpperCase() }), { autoCapitalize: "characters" })}
                    <ErrorLine path="partner.euVatNumber" />
                  </>
                )}
              </>
            ) : (
              <>
                {field("assistant-form-partner-zipCode", t("assistant.form.partner.zipCode"), partner.zipCode ?? "", (v) => patchPartner({ zipCode: v }), { keyboardType: "numbers-and-punctuation" })}
                <ErrorLine path="partner.zipCode" />
                {field("assistant-form-partner-city", t("assistant.form.partner.city"), partner.city ?? "", (v) => patchPartner({ city: v }))}
                <ErrorLine path="partner.city" />
                {field("assistant-form-partner-address", t("assistant.form.partner.address"), partner.address ?? "", (v) => patchPartner({ address: v }))}
                <ErrorLine path="partner.address" />
              </>
            )}
          </VStack>
        ) : null}
        <ErrorLine path="partner" />
      </VStack>

      {/* Items */}
      <VStack className="gap-2.5">
        <Text className="text-[13px] font-semibold text-muted-ink">{t("assistant.form.lines.title")}</Text>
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
                  testID={`assistant-form-remove-line-${i}`}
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
            {field(`assistant-form-line-${i}-description`, t("assistant.form.lines.description"), r.description, (v) => patchRow(r.key, { description: v }))}
            <ErrorLine path={`lineItems[${i}].description`} />
            <HStack className="gap-2">
              <VStack className="min-w-0 flex-1">
                {field(`assistant-form-line-${i}-quantity`, t("assistant.form.lines.quantity"), r.quantity, (v) => patchRow(r.key, { quantity: v }), { keyboardType: "decimal-pad" })}
                <ErrorLine path={`lineItems[${i}].quantity`} />
              </VStack>
              <VStack className="min-w-0 flex-1">
                {field(`assistant-form-line-${i}-unit`, t("assistant.form.lines.unit"), r.unit, (v) => patchRow(r.key, { unit: v }))}
                <ErrorLine path={`lineItems[${i}].unit`} />
              </VStack>
            </HStack>
            {field(`assistant-form-line-${i}-unitPrice`, t("assistant.form.lines.unitPrice"), r.unitPrice, (v) => patchRow(r.key, { unitPrice: v }), { keyboardType: "decimal-pad" })}
            <ErrorLine path={`lineItems[${i}].unitPrice`} />
            <Text className="text-[13px] text-muted-ink">{t("assistant.form.lines.vat")}</Text>
            <Chips options={vatOptionsFor(r.vat)} value={r.vat} onChange={(v) => patchRow(r.key, { vat: v })} label={t("assistant.form.lines.vat")} testPrefix={`assistant-form-line-${i}-vat`} disabled={lock} />
            <ErrorLine path={`lineItems[${i}].vat`} />
            {r.vat === "TAM" ? (
              <>
                <Text className="text-[13px] text-muted-ink">{t("assistant.form.lines.tamActivity")}</Text>
                <Chips options={tamOptions} value={r.tamActivity ?? null} onChange={(v) => patchRow(r.key, { tamActivity: v })} label={t("assistant.form.lines.tamActivity")} testPrefix={`assistant-form-line-${i}-tam`} disabled={lock} />
                <ErrorLine path={`lineItems[${i}].tamActivity`} />
              </>
            ) : null}
          </VStack>
        ))}
        {card.options.vatLocked ? <Text className="text-xs text-muted-ink">{t("assistant.form.vatLocked")}</Text> : null}
        {rows.length < INVOICE_FORM_MAX_LINES ? (
          <Button
            variant="secondary"
            size="md"
            className="self-start phone:h-11"
            isDisabled={lock}
            accessibilityLabel={t("assistant.form.lines.add")}
            testID="assistant-form-add-line"
            onPress={() => {
              touch();
              setRows((prev) => [...prev, toRow({ description: "", quantity: null, unit: "db", unitPrice: null, vat: rows[rows.length - 1]?.vat ?? null, tamActivity: rows[rows.length - 1]?.tamActivity })]);
            }}
          >
            <Plus size={16} color={icons.primary} />
            <ButtonText>{t("assistant.form.lines.add")}</ButtonText>
          </Button>
        ) : null}
      </VStack>

      {/* Dates, method, currency */}
      <VStack className="gap-2">
        {field("assistant-form-issueDate", t("assistant.form.issueDate"), issueDate, (v) => { touch(); setIssueDate(v); }, { placeholder: t("assistant.form.dateHint"), autoCapitalize: "none" })}
        <ErrorLine path="issueDate" />
        {field("assistant-form-dueDate", t("assistant.form.dueDate"), dueDate, (v) => { touch(); setDueDate(v); }, { placeholder: t("assistant.form.dateHint"), autoCapitalize: "none" })}
        <ErrorLine path="dueDate" />
        {card.dueDateSource === "fallback" ? (
          <Notice tone="warn" testID="assistant-form-fallback-hint">
            {t("assistant.form.dueDateFallback")}
          </Notice>
        ) : null}
        {card.dueDateSource === "fallback" && onOpenSettings ? (
          <Pressable accessibilityRole="link" accessibilityLabel={t("assistant.form.dueDateSettings")} testID="assistant-form-settings-link" onPress={onOpenSettings} className="min-h-[40px] phone:min-h-[44px] justify-center">
            <Text className="text-[13px] font-semibold text-primary">{t("assistant.form.dueDateSettings")}</Text>
          </Pressable>
        ) : null}
        <Text className="text-[13px] text-muted-ink">{t("assistant.form.paymentMethod.label")}</Text>
        <Chips
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`assistant.form.paymentMethod.${m}`) }))}
          value={method}
          onChange={(v) => { touch(); setMethod(v); }}
          label={t("assistant.form.paymentMethod.label")}
          testPrefix="assistant-form-method"
          disabled={lock}
        />
        <Text className="text-[13px] text-muted-ink">{t("assistant.form.currency")}</Text>
        <Chips
          options={card.options.currencies.map((c) => ({ value: c, label: c }))}
          value={currency}
          onChange={(v) => { touch(); setCurrency(v); }}
          label={t("assistant.form.currency")}
          testPrefix="assistant-form-currency"
          disabled={lock}
        />
      </VStack>

      <HStack className="gap-2">
        <Button size="md" className="flex-1 phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.submit")} testID="assistant-form-submit" onPress={submit}>
          <ButtonText>{t(busy ? "assistant.form.submitting" : "assistant.form.submit")}</ButtonText>
        </Button>
        <Button variant="secondary" size="md" className="phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.cancel")} testID="assistant-form-cancel" onPress={onCancel}>
          <ButtonText>{t("assistant.form.cancel")}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
}
