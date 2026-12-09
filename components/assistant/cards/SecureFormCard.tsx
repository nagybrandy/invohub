// components/assistant/cards/SecureFormCard.tsx
// A local form for something that must never pass through the model: NAV
// technical-user credentials, the login e-mail or password. The model only
// asked for this card (request_secure_update, no values). What is typed lives
// in this component's state, is posted by submitSecureUpdate straight to the
// existing settings / auth endpoints, is cleared right after, and only
// "updated" / "failed" is reported back to the chat.
import * as React from "react";
import { Lock } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { Notice } from "@/components/assistant/cards/Notice";
import { Button, ButtonText } from "@/components/ui/button";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { SecureFormKind } from "@/lib/assistant/cards";
import { submitSecureUpdate, type SecureResult, type SecureValues } from "@/lib/assistant/secure-update";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-password-rules";

type FieldSpec = { name: string; secret: boolean; autoComplete: string; keyboardType?: "email-address" };

export const SECURE_FORM_FIELDS: Record<SecureFormKind, FieldSpec[]> = {
  nav_credentials: [
    { name: "navTechnicalUser", secret: false, autoComplete: "off" },
    { name: "navTechnicalPassword", secret: true, autoComplete: "off" },
    { name: "navXmlSignKey", secret: true, autoComplete: "off" },
    { name: "navXmlChangeKey", secret: true, autoComplete: "off" },
  ],
  login_email: [{ name: "newEmail", secret: false, autoComplete: "email", keyboardType: "email-address" }],
  login_password: [
    { name: "currentPassword", secret: true, autoComplete: "current-password" },
    { name: "newPassword", secret: true, autoComplete: "new-password" },
    { name: "confirmPassword", secret: true, autoComplete: "new-password" },
  ],
};

export type SecureFormCardProps = {
  kind: SecureFormKind;
  /** Called once with the outcome only; never with the values. */
  onResult: (kind: SecureFormKind, result: SecureResult) => void;
  submit?: typeof submitSecureUpdate;
};

export function SecureFormCard({ kind, onResult, submit = submitSecureUpdate }: SecureFormCardProps) {
  const { t } = useTranslation();
  const fields = SECURE_FORM_FIELDS[kind];
  const [values, setValues] = React.useState<SecureValues>({});
  const [state, setState] = React.useState<"idle" | "busy" | "updated" | "failed" | "invalid">("idle");

  const filled = fields.some((f) => (values[f.name] ?? "").trim() !== "");

  async function onSubmit() {
    if (state === "busy" || !filled) return;
    if (kind === "login_password") {
      const next = values.newPassword ?? "";
      if (next.length < MIN_PASSWORD_LENGTH || next !== (values.confirmPassword ?? "") || !values.currentPassword) {
        setState("invalid");
        return;
      }
    }
    setState("busy");
    const { confirmPassword: _confirm, ...toSend } = values;
    const result = await submit(kind, toSend);
    // Wipe what was typed whatever the outcome.
    setValues({});
    setState(result);
    onResult(kind, result);
  }

  const done = state === "updated";
  return (
    <VStack className="gap-2.5 rounded-card border border-line bg-surface p-3.5" testID={`assistant-secure-form-${kind}`}>
      <CardHeader icon={Lock} title={t(`assistant.secure.title.${kind}`)} />
      <Notice tone="info">{t("assistant.secure.note")}</Notice>
      {done ? (
        <Notice tone="ok" testID="assistant-secure-done" accessibilityLiveRegion="polite" focusOnMount>
          {t(`assistant.secure.done.${kind}`)}
        </Notice>
      ) : (
        <>
          {fields.map((f) => (
            <VStack key={f.name} className="gap-1">
              <Text className="text-[13px] text-muted-ink">{t(`assistant.secure.fields.${f.name}`)}</Text>
              <Input className="h-11">
                <InputField
                  value={values[f.name] ?? ""}
                  onChangeText={(v: string) => setValues((prev) => ({ ...prev, [f.name]: v }))}
                  secureTextEntry={f.secret}
                  autoComplete={f.autoComplete as never}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType={f.keyboardType}
                  accessibilityLabel={t(`assistant.secure.fields.${f.name}`)}
                  testID={`assistant-secure-${f.name}`}
                />
              </Input>
            </VStack>
          ))}
          {state === "failed" ? (
            <Notice tone="err" accessibilityRole="alert" testID="assistant-secure-failed">
              {t("assistant.secure.failed")}
            </Notice>
          ) : null}
          {state === "invalid" ? (
            <Notice tone="err" accessibilityRole="alert" testID="assistant-secure-invalid">
              {t("assistant.secure.invalid")}
            </Notice>
          ) : null}
          <Button
            size="md"
            className="phone:h-11"
            isDisabled={state === "busy" || !filled}
            accessibilityLabel={t("assistant.secure.submit")}
            testID="assistant-secure-submit"
            onPress={() => void onSubmit()}
          >
            <ButtonText>{t("assistant.secure.submit")}</ButtonText>
          </Button>
        </>
      )}
    </VStack>
  );
}
