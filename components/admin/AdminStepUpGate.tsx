// components/admin/AdminStepUpGate.tsx
// Second factor for the admin area (lib/admin/step-up.ts): until this session
// confirmed the code e-mailed to the admin's own login address, the admin
// screens are not rendered (the API refuses them anyway).
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { ApiError, apiFetch } from "@/lib/api/client";

type Status = "loading" | "locked" | "verified";

const post = (body: object) =>
  apiFetch<{ sent?: boolean; verified?: boolean }>("/api/admin/step-up", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export function AdminStepUpGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState<Status>("loading");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    apiFetch<{ verified: boolean }>("/api/admin/step-up")
      .then((r) => alive && setStatus(r.verified ? "verified" : "locked"))
      .catch(() => alive && setStatus("locked"));
    return () => {
      alive = false;
    };
  }, []);

  const run = async (body: object, onOk: (r: { sent?: boolean; verified?: boolean }) => void) => {
    setBusy(true);
    setError(null);
    try {
      onOk(await post(body));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "unknown");
    } finally {
      setBusy(false);
    }
  };

  if (status === "verified") return <>{children}</>;
  if (status === "loading") return null;

  const knownErrors = ["wrong_code", "expired", "too_many_attempts", "no_code", "too_soon", "send_failed"];
  return (
    <VStack className="flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-md p-6">
        <VStack className="gap-4">
          <Heading size="lg">{t("admin.stepUp.title")}</Heading>
          <Text className="text-typography-600">{t(sent ? "admin.stepUp.sentHint" : "admin.stepUp.hint")}</Text>
          <Button testID="admin-step-up-send" variant="outline" isDisabled={busy} onPress={() => void run({ action: "send" }, () => setSent(true))}>
            <ButtonText>{t(sent ? "admin.stepUp.resend" : "admin.stepUp.send")}</ButtonText>
          </Button>
          <Input>
            <InputField
              value={code}
              onChangeText={(v: string) => setCode(v.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              accessibilityLabel={t("admin.stepUp.codeLabel")}
            />
          </Input>
          {error ? (
            <Text className="text-error-600">
              {t(knownErrors.includes(error) ? `admin.stepUp.error.${error}` : "admin.stepUp.error.unknown")}
            </Text>
          ) : null}
          <Button
            testID="admin-step-up-verify"
            isDisabled={busy || code.length !== 6}
            onPress={() => void run({ action: "verify", code }, (r) => r.verified && setStatus("verified"))}
          >
            <ButtonText>{t("admin.stepUp.verify")}</ButtonText>
          </Button>
        </VStack>
      </Card>
    </VStack>
  );
}
