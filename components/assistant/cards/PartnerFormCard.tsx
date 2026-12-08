// The form the SERVER attaches when create_partner is missing facts (spec
// 2026-12-07 §2, kind "partner"). Pressing the button posts the values to POST
// /api/assistant/form, which validates again (same module) and answers with the
// usual confirm card: nothing is created until the user confirms THAT. Same three
// states as the invoice form: live, answered (read-only summary), superseded.
import * as React from "react";
import { UserPlus } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useKeptState } from "@/components/assistant/KeptState";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { NewBuyerFields, type FieldRenderer, type NewBuyerValue } from "@/components/assistant/cards/NewBuyerFields";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { PartnerFormCardData, PartnerFormValues } from "@/lib/assistant/cards";
import type { FormError } from "@/lib/assistant/forms/invoice-form";
import { validatePartnerForm } from "@/lib/assistant/forms/partner-form";
import { focusElement } from "@/lib/ui/focus-element";

export type PartnerFormCardMode = "live" | "answered" | "superseded";

export type PartnerFormCardProps = {
  card: PartnerFormCardData;
  mode: PartnerFormCardMode;
  /** What was submitted (answered state). */
  submittedValues?: PartnerFormValues;
  /** A submit is on the way: inputs and the button are disabled. */
  busy?: boolean;
  /** Errors the server returned (422), shown under the same fields. */
  serverErrors?: FormError[] | null;
  onSubmit: (values: PartnerFormValues) => void;
  /** A submit failed validation and no text field could take focus: bring the card's top into view. */
  onInvalid?: () => void;
  /** Where the live form keeps its edits (KeptState), so a dock toggle does not lose them. */
  keepPrefix?: string;
};

const ID = "assistant-partner-form-";

export function PartnerFormCard(props: PartnerFormCardProps) {
  const { card, mode, submittedValues } = props;
  const { t } = useTranslation();
  const keep = props.keepPrefix ?? `form:${card.formId}`;
  const [cancelled, setCancelled] = useKeptState(`${keep}:cancelled`, false);

  if (mode === "answered") {
    const v = submittedValues ?? card.values;
    return (
      <VStack className="gap-2 rounded-card border border-line bg-surface p-3.5" testID={`${ID}summary`}>
        <CardHeader icon={UserPlus} title={t("assistant.form.summaryTitle")} meta={t("assistant.form.partnerTitle")} tone="neutral" />
        {v.name ? <Text className="text-sm font-semibold text-ink">{v.name}</Text> : null}
      </VStack>
    );
  }
  if (mode === "superseded" || cancelled) {
    return (
      <Box className="rounded-card border border-line bg-neutral-wash px-3.5 py-2.5" testID={`${ID}superseded`}>
        <Text className="text-[13px] text-muted-ink">
          {t("assistant.form.partnerTitle")} · {t("assistant.form.notSent")}
        </Text>
      </Box>
    );
  }
  return <LiveForm {...props} keepPrefix={keep} onCancel={() => setCancelled(true)} />;
}

const clean = (s: string | undefined) => (s ?? "").trim();

function LiveForm({ card, busy = false, serverErrors, onSubmit, onInvalid, onCancel, keepPrefix: keep = `form:${card.formId}` }: PartnerFormCardProps & { onCancel: () => void }) {
  const { t } = useTranslation();
  const [buyer, setBuyer] = useKeptState<NewBuyerValue>(`${keep}:buyer`, () => ({ ...card.values }));
  const [email, setEmail] = useKeptState(`${keep}:email`, card.values.email ?? "");
  // Errors appear on the first submit press, then follow the fields live.
  const [attempted, setAttempted] = useKeptState(`${keep}:attempted`, false);
  const inputs = React.useRef<Record<string, unknown>>({});

  const values: PartnerFormValues = React.useMemo(() => {
    const out: PartnerFormValues = { clientType: buyer.clientType, name: clean(buyer.name) };
    for (const k of ["taxNumber", "euVatNumber", "zipCode", "city", "address", "country"] as const) {
      if (clean(buyer[k])) out[k] = clean(buyer[k]);
    }
    if (clean(email)) out.email = clean(email);
    return out;
  }, [buyer, email]);

  const localErrors = React.useMemo(() => (attempted ? validatePartnerForm(values) : []), [attempted, values]);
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
  const fieldId = (path: string) => `${ID}${path}`;

  function submit() {
    if (lock) return;
    setAttempted(true);
    const found = validatePartnerForm(values);
    if (found.length > 0) {
      const first = found.map((e) => inputs.current[fieldId(e.path)]).find(Boolean);
      if (first) focusElement(first);
      else onInvalid?.();
      return;
    }
    onSubmit(values);
  }

  const field: FieldRenderer = (id, label, value, onChange, extra = {}) => (
    <VStack className="gap-1" key={id}>
      <Text className="text-[13px] text-muted-ink">{label}</Text>
      <Input className="h-11" isInvalid={errors.some((e) => fieldId(e.path) === id)}>
        <InputField ref={(node: unknown) => { inputs.current[id] = node; }} value={value} onChangeText={onChange} editable={!lock} accessibilityLabel={label} testID={id} {...extra} />
      </Input>
    </VStack>
  );

  return (
    <VStack className="gap-3 rounded-card border border-line bg-surface p-3.5" testID={`${ID}card`} accessibilityLabel={t("assistant.form.partnerTitle")}>
      <CardHeader icon={UserPlus} title={t("assistant.form.partnerTitle")} />
      {errors.length > 0 ? (
        <Notice tone="err" accessibilityRole="alert" testID={`${ID}alert`}>
          {err("") ? (err("")?.code === "forbidden" ? t("assistant.form.errors.forbidden") : t("assistant.form.partnerFailed")) : t("assistant.form.alertTitle")}
        </Notice>
      ) : null}

      <NewBuyerFields
        value={buyer}
        onChange={(patch) => {
          touch();
          setBuyer((b) => ({ ...b, ...patch }));
        }}
        idPrefix={ID}
        pathPrefix=""
        disabled={lock}
        field={field}
        errorLine={(path) => <ErrorLine path={path} />}
      />
      {field(fieldId("email"), t("assistant.form.partner.email"), email, (v) => { touch(); setEmail(v); }, { keyboardType: "email-address", autoCapitalize: "none" })}
      <ErrorLine path="email" />

      <HStack className="gap-2">
        <Button size="md" className="flex-1 phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.partnerSubmit")} testID={`${ID}submit`} onPress={submit}>
          <ButtonText>{t(busy ? "assistant.form.submitting" : "assistant.form.partnerSubmit")}</ButtonText>
        </Button>
        <Button variant="secondary" size="md" className="phone:h-11" isDisabled={lock} accessibilityLabel={t("assistant.form.cancel")} testID={`${ID}cancel`} onPress={onCancel}>
          <ButtonText>{t("assistant.form.cancel")}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
}
