// hooks/useOnlinePayment.ts
// Settings > Online fizetés: the issuer's Stripe Connect status, the hand-off
// to Stripe-hosted onboarding, and the on/off switch for pay links.
import * as React from "react";
import { Linking, Platform } from "react-native";
import { apiFetch, ApiError } from "@/lib/api/client";
import type { BarionStatus } from "@/lib/payments/online/barion-account";
import type { OnlinePaymentStatus } from "@/lib/payments/online/connect";

type StatusResponse = { status: OnlinePaymentStatus; barion?: BarionStatus; canManage: boolean };

const defaultRedirect = (url: string) => {
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else void Linking.openURL(url);
};

export function useOnlinePayment({ redirect = defaultRedirect }: { redirect?: (url: string) => void } = {}) {
  const [status, setStatus] = React.useState<OnlinePaymentStatus | null>(null);
  const [barion, setBarion] = React.useState<BarionStatus | null>(null);
  const [canManage, setCanManage] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);
  const [pending, setPending] = React.useState<"connect" | "toggle" | "barion" | null>(null);

  const refetch = React.useCallback(async () => {
    try {
      const res = await apiFetch<StatusResponse>("/api/payments/online", { cache: "no-store" });
      setStatus(res.status);
      setBarion(res.barion ?? null);
      setCanManage(res.canManage);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refetch();
  }, [refetch]);

  const connect = React.useCallback(async () => {
    setPending("connect");
    setError(false);
    try {
      const res = await apiFetch<{ url?: string }>("/api/payments/online", { method: "POST", body: JSON.stringify({}) });
      if (!res?.url) throw new Error("noUrl");
      redirect(res.url);
    } catch {
      setError(true);
      setPending(null);
    }
  }, [redirect]);

  const setEnabled = React.useCallback(
    async (enabled: boolean) => {
      setPending("toggle");
      setError(false);
      try {
        await apiFetch("/api/payments/online", { method: "PATCH", body: JSON.stringify({ enabled }) });
        await refetch();
      } catch {
        setError(true);
      } finally {
        setPending(null);
      }
    },
    [refetch]
  );

  /** Saves the Barion shop; resolves to the invalid field name, or null on success. Throws on other errors. */
  const saveBarion = React.useCallback(async (posKey: string, payee: string): Promise<"posKey" | "payee" | null> => {
    setPending("barion");
    setError(false);
    try {
      const res = await apiFetch<{ barion: BarionStatus }>("/api/payments/barion", { method: "PUT", body: JSON.stringify({ posKey, payee }) });
      setBarion(res.barion);
      return null;
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) {
        const field = (e.body as { field?: string } | undefined)?.field;
        return field === "payee" ? "payee" : "posKey";
      }
      setError(true);
      return null;
    } finally {
      setPending(null);
    }
  }, []);

  const updateBarion = React.useCallback(async (method: "PATCH" | "DELETE", body?: unknown) => {
    setPending("barion");
    setError(false);
    try {
      const res = await apiFetch<{ barion: BarionStatus }>("/api/payments/barion", { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setBarion(res.barion);
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  }, []);

  return {
    status,
    barion,
    canManage,
    loading,
    error,
    pending,
    refetch,
    connect,
    setEnabled,
    saveBarion,
    setBarionEnabled: (enabled: boolean) => updateBarion("PATCH", { enabled }),
    disconnectBarion: () => updateBarion("DELETE"),
  };
}
