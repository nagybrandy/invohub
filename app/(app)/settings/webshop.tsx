// app/(app)/settings/webshop.tsx
// Settings > Webshop kapcsolatok (W1d, spec §10.1). Platform list, connect
// flow (key shown exactly once), connection cards, rotate and disconnect.
// Owner/admin manage; accountant and viewer see the list read-only (the API
// enforces the same rule - the buttons are only hidden here).
// Shopify (W5) connects through Shopify's own approval page (OAuth), not a
// key: the row appears only when the server offers it (shopifyConnect).
import { planQuotaError } from "@/lib/billing/feature-error";
import * as React from "react";
import { Linking, Platform } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/layout/FormField";
import { StateView } from "@/components/layout/StateView";
import { SettingsNote, SettingsPage, SettingsSection, SettingsSheet } from "@/components/settings/SettingsSheet";
import { ConnectionCard } from "@/components/webshop/ConnectionCard";
import { OneTimeKey } from "@/components/webshop/OneTimeKey";
import { useWebshopConnections } from "@/hooks/useWebshopConnections";
import { ApiError } from "@/lib/api/client";
import { settingsItemKeys } from "@/lib/settings-navigation";
import { getAuthBaseUrl } from "@/lib/auth-url";
import { normalizeShopifyDomain } from "@/lib/shopify/verify";
import { WEBSHOP_PLATFORMS } from "@/lib/webshop/platforms";
import type { ConnectionView } from "@/lib/webshop/connections";
import { type } from "@/lib/ui/type";

const POLL_MS = 5000;

const SHOPIFY_RESULTS = [
  "connected",
  "notConfigured",
  "invalidShop",
  "forbidden",
  "invalidRequest",
  "accountMismatch",
  "shopTaken",
  "quotaReached",
  "tokenExchangeFailed",
  "missingScope",
  "webhookRegistrationFailed",
  "internalError",
] as const;

/** Full-page hand-off to Shopify's approval screen (same-origin route, session cookie included). */
function openShopifyInstall(shop: string) {
  const url = `${getAuthBaseUrl()}/api/shopify/install?shop=${encodeURIComponent(shop)}`;
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else void Linking.openURL(url);
}

type Revealed = { title: string; publicKey: string; secretKey: string; connectionId: string; showScopes: boolean };

export default function WebshopSettingsScreen() {
  const { t } = useTranslation();
  const keys = settingsItemKeys("webshop");
  const { connections, canManage, shopifyConnect, loading, error, refresh, create, rotate, disconnect } = useWebshopConnections();
  const params = useLocalSearchParams<{ shopify?: string; shopifyShop?: string }>();
  const shopifyResult = SHOPIFY_RESULTS.find((r) => r === params.shopify) ?? null;
  const pendingShop = normalizeShopifyDomain(params.shopifyShop);
  const [shopifyOpen, setShopifyOpen] = React.useState(pendingShop !== null);
  const [shopifyDomain, setShopifyDomain] = React.useState(pendingShop ?? "");
  const [shopifyError, setShopifyError] = React.useState<string | null>(null);

  const [connectPlatform, setConnectPlatform] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [shopUrl, setShopUrl] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [revealed, setRevealed] = React.useState<Revealed | null>(null);
  const [rotateTarget, setRotateTarget] = React.useState<ConnectionView | null>(null);
  const [disconnectTarget, setDisconnectTarget] = React.useState<ConnectionView | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  // Step 3: wait for the shop's first ping while the key is on screen.
  const revealedConnection = revealed ? connections.find((c) => c.id === revealed.connectionId) : undefined;
  const connected = revealedConnection ? revealedConnection.displayStatus !== "pending" : false;
  React.useEffect(() => {
    if (!revealed || connected) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [revealed, connected, refresh]);

  async function handleCreate() {
    if (!connectPlatform) return;
    setCreating(true);
    setFormError(null);
    try {
      const created = await create({ platform: connectPlatform, name, shopUrl });
      setRevealed({
        title: t("webshop.connect.secretTitle"),
        publicKey: created.publicKey,
        secretKey: created.secretKey,
        connectionId: created.connectionId,
        showScopes: true,
      });
      setConnectPlatform(null);
      setName("");
      setShopUrl("");
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      const quota = planQuotaError(e);
      if (quota) {
        setFormError(t(quota.key, { limit: quota.limit }));
        return;
      }
      setFormError(
        code === "invalidUrl" || code === "invalidName" || code === "invalidPlatform"
          ? t(`webshop.connect.${code}`)
          : t("webshop.connect.createFailed"),
      );
    } finally {
      setCreating(false);
    }
  }

  function handleShopifyContinue() {
    const shop = normalizeShopifyDomain(shopifyDomain);
    if (!shop) {
      setShopifyError(t("webshop.shopify.invalidDomain"));
      return;
    }
    setShopifyError(null);
    openShopifyInstall(shop);
  }

  async function handleRotate() {
    if (!rotateTarget) return;
    setBusy(true);
    setMessage(null);
    try {
      const key = await rotate(rotateTarget.id);
      setRevealed({
        title: t("webshop.rotate.newKeyTitle"),
        publicKey: key.publicKey,
        secretKey: key.secretKey,
        connectionId: rotateTarget.id,
        showScopes: false,
      });
      setRotateTarget(null);
    } catch {
      setMessage(t("webshop.rotate.failed"));
      setRotateTarget(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!disconnectTarget) return;
    setBusy(true);
    setMessage(null);
    try {
      await disconnect(disconnectTarget.id);
      if (revealed?.connectionId === disconnectTarget.id) setRevealed(null);
    } catch {
      setMessage(t("webshop.disconnect.failed"));
    } finally {
      setDisconnectTarget(null);
      setBusy(false);
    }
  }

  const connectionsBody = (() => {
    if (loading && connections.length === 0) return <StateView kind="loading" skeletonRows={2} />;
    if (error && connections.length === 0) {
      return <StateView kind="error" title={t("webshop.settings.loadFailed")} description={error} onRetry={() => void refresh()} />;
    }
    if (connections.length === 0) {
      return <Text testID="webshop-no-connections" className={type.meta}>{t("webshop.settings.noConnections")}</Text>;
    }
    return connections.map((c) => (
      <ConnectionCard key={c.id} connection={c} canManage={canManage} onRotate={setRotateTarget} onDisconnect={setDisconnectTarget} />
    ));
  })();

  return (
    <SettingsPage title={t(keys.title)} lead={t(keys.lead)} testID="settings-webshop">
      {!canManage && !loading ? (
        <SettingsNote tone="info" testID="webshop-read-only">
          {t("webshop.settings.readOnlyNote")}
        </SettingsNote>
      ) : null}

      {shopifyResult ? (
        <SettingsNote tone={shopifyResult === "connected" ? "ok" : "err"} testID={`webshop-shopify-result-${shopifyResult}`}>
          {t(`webshop.shopify.result.${shopifyResult}`)}
        </SettingsNote>
      ) : null}

      {revealed ? (
        <OneTimeKey
          title={revealed.title}
          publicKey={revealed.publicKey}
          secretKey={revealed.secretKey}
          showScopes={revealed.showScopes}
          connected={revealed.showScopes ? connected : undefined}
          onDone={() => setRevealed(null)}
        />
      ) : null}

      <SettingsSheet>
        <SettingsSection title={t("webshop.settings.platformsTitle")} testID="webshop-platforms">
          {WEBSHOP_PLATFORMS.map((p) => (
            <Box key={p.id} testID={`webshop-platform-${p.id}`} className="min-h-[44px] flex-row items-center justify-between gap-3">
              <Text numberOfLines={1} className={`${type.itemTitle} min-w-0 flex-1`}>
                {t(`webshop.platform.${p.id}`)}
              </Text>
              {p.id === "shopify" && shopifyConnect ? (
                canManage ? (
                  <Button
                    testID="webshop-connect-shopify"
                    size="form"
                    className="min-h-[44px]"
                    onPress={() => {
                      setConnectPlatform(null);
                      setShopifyError(null);
                      setShopifyOpen(true);
                    }}
                  >
                    <ButtonText>{t("webshop.settings.connectButton")}</ButtonText>
                  </Button>
                ) : null
              ) : p.availability === "available" ? (
                canManage ? (
                  <Button
                    testID={`webshop-connect-${p.id}`}
                    size="form"
                    className="min-h-[44px]"
                    onPress={() => {
                      setRevealed(null);
                      setFormError(null);
                      setShopifyOpen(false);
                      setConnectPlatform(p.id);
                    }}
                  >
                    <ButtonText>{t("webshop.settings.connectButton")}</ButtonText>
                  </Button>
                ) : null
              ) : (
                <Box testID={`webshop-coming-soon-${p.id}`} className="rounded-pill bg-neutral-wash px-[9px] py-[2px]">
                  <Text className="text-xs text-muted-ink">{t("webshop.settings.comingSoon")}</Text>
                </Box>
              )}
            </Box>
          ))}

          {canManage && shopifyConnect && shopifyOpen ? (
            <Box testID="webshop-shopify-form" className="gap-3 rounded-control border border-line p-3.5">
              <Text className={type.itemTitle}>{t("webshop.shopify.title")}</Text>
              {pendingShop ? <Text className={type.meta}>{t("webshop.shopify.pendingShop", { shop: pendingShop })}</Text> : null}
              <FormField label={t("webshop.shopify.domainLabel")}>
                <Input>
                  <InputField
                    testID="webshop-shopify-domain"
                    accessibilityLabel={t("webshop.shopify.domainLabel")}
                    value={shopifyDomain}
                    onChangeText={setShopifyDomain}
                    placeholder={t("webshop.shopify.domainPlaceholder")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                </Input>
              </FormField>
              <Text className={type.meta}>{t("webshop.shopify.hint")}</Text>
              {shopifyError ? <Text testID="webshop-shopify-error" className="text-sm text-err">{shopifyError}</Text> : null}
              <Box className="flex-row flex-wrap gap-2">
                <Button testID="webshop-shopify-continue" className="min-h-[44px]" onPress={handleShopifyContinue}>
                  <ButtonText>{t("webshop.shopify.continue")}</ButtonText>
                </Button>
                <Button variant="secondary" className="min-h-[44px]" onPress={() => setShopifyOpen(false)}>
                  <ButtonText>{t("webshop.connect.cancel")}</ButtonText>
                </Button>
              </Box>
            </Box>
          ) : null}

          {canManage && connectPlatform ? (
            <Box testID="webshop-connect-form" className="gap-3 rounded-control border border-line p-3.5">
              <Text className={type.itemTitle}>{t("webshop.connect.title")}</Text>
              <FormField label={t("webshop.connect.nameLabel")}>
                <Input>
                  <InputField
                    testID="webshop-name"
                    accessibilityLabel={t("webshop.connect.nameLabel")}
                    value={name}
                    onChangeText={setName}
                    placeholder={t("webshop.connect.namePlaceholder")}
                    maxLength={80}
                  />
                </Input>
              </FormField>
              <FormField label={t("webshop.connect.urlLabel")}>
                <Input>
                  <InputField
                    testID="webshop-url"
                    accessibilityLabel={t("webshop.connect.urlLabel")}
                    value={shopUrl}
                    onChangeText={setShopUrl}
                    placeholder={t("webshop.connect.urlPlaceholder")}
                    autoCapitalize="none"
                    keyboardType="url"
                  />
                </Input>
              </FormField>
              {formError ? <Text testID="webshop-form-error" className="text-sm text-err">{formError}</Text> : null}
              <Box className="flex-row flex-wrap gap-2">
                <Button testID="webshop-create" className="min-h-[44px]" onPress={() => void handleCreate()} disabled={creating}>
                  {creating ? <ButtonSpinner /> : <ButtonText>{t("webshop.connect.createButton")}</ButtonText>}
                </Button>
                <Button variant="secondary" className="min-h-[44px]" onPress={() => setConnectPlatform(null)} disabled={creating}>
                  <ButtonText>{t("webshop.connect.cancel")}</ButtonText>
                </Button>
              </Box>
            </Box>
          ) : null}
        </SettingsSection>

        <SettingsSection title={t("webshop.settings.connectionsTitle")} testID="webshop-connections">
          {message ? <Text className="text-sm text-err">{message}</Text> : null}
          {connectionsBody}
        </SettingsSection>
      </SettingsSheet>

      <ConfirmDialog
        open={rotateTarget !== null}
        title={t("webshop.rotate.title")}
        message={t("webshop.rotate.message")}
        confirmLabel={t("webshop.rotate.confirm")}
        cancelLabel={t("webshop.connect.cancel")}
        busy={busy}
        onConfirm={() => void handleRotate()}
        onCancel={() => setRotateTarget(null)}
        testID="webshop-rotate-dialog"
      />
      <ConfirmDialog
        open={disconnectTarget !== null}
        title={t("webshop.disconnect.title")}
        message={t(disconnectTarget?.platform === "shopify" ? "webshop.shopify.disconnectMessage" : "webshop.disconnect.message")}
        confirmLabel={t("webshop.disconnect.confirm")}
        cancelLabel={t("webshop.connect.cancel")}
        destructive
        busy={busy}
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setDisconnectTarget(null)}
        testID="webshop-disconnect-dialog"
      />
    </SettingsPage>
  );
}
