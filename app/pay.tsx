// app/pay.tsx
// PUBLIC online invoice payment page (/pay?token=...). The customer sees the
// invoice summary and hands off to Stripe Checkout on the issuer's own Stripe
// account. Speaks the invoice's language (Hungarian, else English).
import * as React from "react";
import { ActivityIndicator } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Lock, XCircle } from "lucide-react-native";
import { PublicPage, proseStyles } from "@/components/marketing/PublicPage";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { PublicPayView } from "@/lib/payments/online/public-view";
import type { OnlineProvider } from "@/lib/payments/online/store";
import { useIconColors } from "@/lib/theme/icon-colors";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export default function PublicPayScreen({ redirect }: { redirect?: (url: string) => void } = {}) {
  const params = useLocalSearchParams<{ token?: string | string[]; result?: string | string[] }>();
  const { t } = useTranslation();
  const icons = useIconColors();
  const token = first(params.token);
  const returnedPaid = first(params.result) === "success";
  const [view, setView] = React.useState<PublicPayView | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [starting, setStarting] = React.useState<OnlineProvider | null>(null);
  const [startError, setStartError] = React.useState(false);

  React.useEffect(() => {
    if (!token) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    const query = new URLSearchParams({ token });
    const result = first(params.result);
    if (result) query.set("result", result);
    void fetch(`/api/pay?${query.toString()}`)
      .then(async (res) => {
        const body = (await res.json()) as { invoice?: PublicPayView };
        if (!res.ok || !body.invoice) throw new Error("notFound");
        setView(body.invoice);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const lng = view?.language === "en" ? "en" : "hu";
  const tr = (key: string) => t(key, { lng });

  async function pay(provider: OnlineProvider) {
    setStarting(provider);
    setStartError(false);
    try {
      const res = await fetch("/api/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, provider }),
      });
      const body = (await res.json()) as { url?: string };
      if (!res.ok || !body.url) throw new Error("start");
      (redirect ?? ((url: string) => window.location.assign(url)))(body.url);
    } catch {
      setStartError(true);
      setStarting(null);
    }
  }

  const success = returnedPaid || view?.state === "paid";

  return (
    <PublicPage testID="pay-page">
      <Box className="mx-auto w-full max-w-[520px] px-4 py-10 tab:px-6 tab:py-14">
        <VStack className="gap-6">
          <VStack className="items-center gap-2">
            <Box className="h-12 w-12 items-center justify-center rounded-card bg-navy">
              <Text className="font-heading text-base font-bold text-white">IH</Text>
            </Box>
            <Heading size="xl" className={`text-center ${proseStyles.h2}`}>
              {tr("onlinePayment.page.title")}
            </Heading>
          </VStack>

          {loading ? <ActivityIndicator /> : null}

          {!loading && notFound ? (
            <Box testID="pay-not-found" className="rounded-card bg-err-wash p-6" accessibilityRole="alert">
              <VStack className="items-center gap-3">
                <XCircle size={36} color={icons.destructive} />
                <Text className="text-center text-sm font-semibold text-err">{tr("onlinePayment.page.notFound")}</Text>
              </VStack>
            </Box>
          ) : null}

          {!loading && view ? (
            <Box className="rounded-card bg-surface p-6 shadow-card">
              <VStack className="gap-4">
                <VStack className="gap-3">
                  <Row label={tr("onlinePayment.page.seller")} value={view.sellerName} />
                  <Row label={tr("onlinePayment.page.invoiceNumber")} value={view.invoiceNumber} />
                  <Row label={tr("onlinePayment.page.dueDate")} value={view.dueDate} />
                  {view.state === "paid" ? null : (
                    <Row
                      label={tr("onlinePayment.page.amountDue")}
                      value={formatCurrency(view.amountDue, view.currency)}
                      emphasize
                    />
                  )}
                </VStack>

                {success ? (
                  <HStack testID="pay-success" className="items-center justify-center gap-2 rounded-control bg-ok-wash px-3 py-2">
                    <CheckCircle2 size={20} color={icons.ok} />
                    <Text className="text-sm font-semibold text-ok">
                      {tr(returnedPaid ? "onlinePayment.page.success" : "onlinePayment.page.paid")}
                    </Text>
                  </HStack>
                ) : view.state === "payable" ? (
                  <VStack className="gap-3">
                    {view.providers.map((provider) => (
                      <Button
                        key={provider}
                        testID={provider === "stripe" ? "pay-button" : "pay-button-barion"}
                        size="lg"
                        variant={provider === view.providers[0] ? "primary" : "secondary"}
                        disabled={starting !== null}
                        onPress={() => void pay(provider)}
                      >
                        {starting === provider ? <ButtonSpinner /> : null}
                        <ButtonText>{tr(provider === "stripe" ? "onlinePayment.page.payButton" : "onlinePayment.page.payBarion")}</ButtonText>
                      </Button>
                    ))}
                    {startError ? (
                      <Text testID="pay-error" className="text-center text-sm text-err" accessibilityRole="alert">
                        {tr("onlinePayment.page.error")}
                      </Text>
                    ) : null}
                    <HStack className="items-center justify-center gap-2">
                      <Lock size={14} color={icons.muted} />
                      <Text className="text-xs text-muted-ink">
                        {tr(view.providers.includes("stripe") ? "onlinePayment.page.secureNote" : "onlinePayment.page.secureNoteBarion")}
                      </Text>
                    </HStack>
                  </VStack>
                ) : (
                  <Text testID="pay-unavailable" className="text-center text-sm text-muted-ink">
                    {tr("onlinePayment.page.unavailable")}
                  </Text>
                )}
              </VStack>
            </Box>
          ) : null}
        </VStack>
      </Box>
    </PublicPage>
  );
}

function Row({ label, value, emphasize = false }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <HStack className="items-start justify-between gap-4">
      <Text className="text-sm text-muted-ink">{label}</Text>
      <Text className={`max-w-[60%] text-right ${emphasize ? "font-heading text-lg font-bold text-ink" : "text-sm text-ink"}`}>
        {value}
      </Text>
    </HStack>
  );
}
