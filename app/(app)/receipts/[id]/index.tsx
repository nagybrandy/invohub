// app/(app)/receipts/[id]/index.tsx
import * as React from "react";
import { ActivityIndicator, Linking, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { PageHeader } from "@/components/layout/PageHeader";
import { routes } from "@/lib/navigation";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { ReceiptNavCard } from "@/components/receipts/ReceiptNavCard";
import { ReceiptStatusChip } from "@/components/receipts/ReceiptStatusChip";
import { Pressable } from "@/components/ui/pressable";
import { TAP_TARGET_MIN_H } from "@/lib/ui/tap-target";
import { confirmAsync } from "@/lib/ui/confirm";
import { ApiError } from "@/lib/api/client";
import { apiFetch } from "@/lib/api/client";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { ReceiptRecord } from "@/lib/receipts/service";
import QRCode from "react-native-qrcode-svg";
import { formatDateWithTime } from "@/lib/dates/format";
import { useRouteParam } from "@/lib/routing/route-param";

type LinkedReceipt = { id: string; receiptNumber: string; relation: "stornoOf" | "cancelledBy" };

// Stable server error codes (app/api/receipts/[id]/storno+api.ts) -> i18n key.
const STORNO_ERROR_I18N_KEY: Record<string, string> = {
  receiptAlreadyCancelled: "receipts.storno.alreadyCancelled",
  receiptIsStorno: "receipts.storno.isStorno",
};

export default function ReceiptDetailScreen() {
  const { t } = useTranslation();
  const id = useRouteParam("id");
  const [receipt, setReceipt] = React.useState<ReceiptRecord | null>(null);
  const [navMode, setNavMode] = React.useState<"demo" | "test" | "production">("demo");
  const [navReportId, setNavReportId] = React.useState<string | null>(null);
  const [navError, setNavError] = React.useState<string | null>(null);
  const [linked, setLinked] = React.useState<LinkedReceipt | null>(null);
  const [stornoBusy, setStornoBusy] = React.useState(false);
  const [stornoMessage, setStornoMessage] = React.useState<string | null>(null);
  const [stornoError, setStornoError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    if (!id) {
      setError(t("receipts.notFound"));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{
        receipt: ReceiptRecord;
        linkedReceipt?: LinkedReceipt | null;
        navMode?: "demo" | "test" | "production";
        navReportId?: string | null;
        navError?: string | null;
      }>(`/api/receipts/${id}`);
      setReceipt(data.receipt);
      setLinked(data.linkedReceipt ?? null);
      setNavMode(data.navMode ?? "demo");
      setNavReportId(data.navReportId ?? null);
      setNavError(data.navError ?? null);
    } catch (e) {
      setReceipt(null);
      setError(e instanceof Error ? e.message : t("receipts.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  async function handleStorno() {
    if (!id || stornoBusy) return;
    const confirmed = await confirmAsync({
      title: t("receipts.storno.title"),
      message: t("receipts.storno.message"),
      confirmLabel: t("receipts.storno.confirm"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    setStornoBusy(true);
    setStornoError(null);
    setStornoMessage(null);
    try {
      const data = await apiFetch<{ receipt: ReceiptRecord }>(`/api/receipts/${id}/storno`, {
        method: "POST",
      });
      setStornoMessage(t("receipts.storno.created", { number: data.receipt.receiptNumber }));
      router.push(routes.receiptDetail(data.receipt.id));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      const key = code ? STORNO_ERROR_I18N_KEY[code] : undefined;
      setStornoError(key ? t(key) : t("receipts.storno.failed"));
    } finally {
      setStornoBusy(false);
    }
  }

  async function copyLink(url: string) {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(url);
    }
  }

  if (loading) {
    return (
      <ScreenLayout>
        <ActivityIndicator />
      </ScreenLayout>
    );
  }

  if (!receipt) {
    return (
      <ScreenLayout>
        <VStack space="md">
          <Text className="text-err">{error ?? t("receipts.notFound")}</Text>
          <Button variant="outline" onPress={() => void reload()}>
            <ButtonText>{t("common.refresh")}</ButtonText>
          </Button>
          <Button variant="outline" onPress={() => router.back()}>
            <ButtonText>{t("receipts.back")}</ButtonText>
          </Button>
        </VStack>
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout
      header={
        <PageHeader
          breadcrumb={[{ label: t("nav.receipts"), href: routes.receipts }, { label: receipt.receiptNumber }]}
          title={receipt.receiptNumber}
          subtitle={receipt.clientName ?? t("receipts.title")}
          meta={<ReceiptStatusChip receipt={receipt} />}
        />
      }
    >
      <VStack space="lg">
        {linked ? (
          <Card className="p-4">
            <VStack space="xs">
              <Heading size="sm">{t("receipts.storno.linkedHeading")}</Heading>
              <Pressable
                onPress={() => router.push(routes.receiptDetail(linked.id))}
                accessibilityRole="link"
                className={`justify-center ${TAP_TARGET_MIN_H}`}
              >
                <Text size="sm" className="text-primary">
                  {t(
                    linked.relation === "cancelledBy"
                      ? "receipts.storno.cancelledBy"
                      : "receipts.storno.stornoOf",
                    { number: linked.receiptNumber }
                  )}
                </Text>
              </Pressable>
            </VStack>
          </Card>
        ) : null}

        <Card className="items-center p-6">
          <VStack space="md" className="items-center">
            <QRCode value={receipt.qrUrl} size={200} />
            <Text size="xs" className="text-center text-muted-ink">
              {t("receipts.qrHint")}
            </Text>
          </VStack>
        </Card>

        <Card className="p-4">
          <VStack space="sm">
            <HStack className="justify-between">
              <Text size="sm" className="text-muted-ink">
                {t("receipts.issued")}
              </Text>
              <Text>{formatDateWithTime(receipt.issuedAt)}</Text>
            </HStack>
            <HStack className="justify-between">
              <Text size="sm" className="text-muted-ink">
                {t("receipts.amount")}
              </Text>
              <Text className="text-lg font-bold">
                {formatCurrency(receipt.totalAmount, receipt.currency)}
              </Text>
            </HStack>
            {receipt.clientName ? (
              <HStack className="justify-between">
                <Text size="sm" className="text-muted-ink">
                  {t("receipts.client")}
                </Text>
                <Text>{receipt.clientName}</Text>
              </HStack>
            ) : null}
          </VStack>
        </Card>

        {receipt.lineItems.length > 0 ? (
          <Card className="p-4">
            <VStack space="sm">
              <Heading size="sm">{t("receipts.lineItems")}</Heading>
              {receipt.lineItems.map((li, idx) => (
                <HStack key={idx} className="items-center justify-between border-b border-line pb-2 last:border-b-0">
                  <VStack>
                    <Text size="sm" className="font-medium">{li.description}</Text>
                    <Text size="xs" className="text-muted-ink">
                      {li.quantity} × {formatCurrency(li.unitPrice, receipt.currency)} ({li.vatCategory === "TAM" ? t("receipts.vatTam") : `${li.vatRate}% VAT`})
                    </Text>
                  </VStack>
                  <Text size="sm" className="font-medium">
                    {formatCurrency(li.quantity * li.unitPrice * (1 + li.vatRate / 100), receipt.currency)}
                  </Text>
                </HStack>
              ))}
            </VStack>
          </Card>
        ) : null}

        <ReceiptNavCard
          navSubmitted={receipt.navSubmitted}
          navMode={navMode}
          navReportId={navReportId}
          navError={navError}
          currency={receipt.currency}
        />

        <Text size="xs" selectable className="font-mono text-muted-ink">
          {receipt.qrUrl}
        </Text>

        <HStack space="sm" className="flex-wrap">
          <Button onPress={() => void Linking.openURL(receipt.qrUrl)}>
            <ButtonText>{t("receipts.openVerify")}</ButtonText>
          </Button>
          <Button variant="outline" onPress={() => void copyLink(receipt.qrUrl)}>
            <ButtonText>{t("receipts.copyLink")}</ButtonText>
          </Button>
        </HStack>

        {stornoMessage ? <Text className="text-ok">{stornoMessage}</Text> : null}
        {stornoError ? <Text className="text-err">{stornoError}</Text> : null}

        {/* A sztornó receipt cannot itself be cancelled, and a receipt can be
            cancelled once — so the action only shows on an uncancelled original. */}
        {!receipt.stornoOfReceiptId && !receipt.cancelledAt ? (
          <Button
            variant="danger"
            className="self-start"
            disabled={stornoBusy}
            onPress={() => void handleStorno()}
          >
            <ButtonText>{t("receipts.storno.action")}</ButtonText>
          </Button>
        ) : null}
      </VStack>
    </ScreenLayout>
  );
}
