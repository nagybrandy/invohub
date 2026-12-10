// hooks/useOnlinePayment.ts
// Settings > Online fizetés: the issuer's Stripe Connect status, the hand-off
// to Stripe-hosted onboarding, and the on/off switch for pay links.
import * as React from "react";
import { Linking, Platform } from "react-native";
import { apiFetch } from "@/lib/api/client";
import type { OnlinePaymentStatus } from "@/lib/payments/online/connect";

type StatusResponse = { status: OnlinePaymentStatus; canManage: boolean };

const defaultRedirect = (url: string) => {
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else void Linking.openURL(url);
};

export function useOnlinePayment({ redirect = defaultRedirect }: { redirect?: (url: string) => void } = {}) {
  const [status, setStatus] = React.useState<OnlinePaymentStatus | null>(null);
  const [canManage, setCanManage] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);
  const [pending, setPending] = React.useState<"connect" | "toggle" | null>(null);

  const refetch = React.useCallback(async () => {
    try {
      const res = await apiFetch<StatusResponse>("/api/payments/online", { cache: "no-store" });
      setStatus(res.status);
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

  return { status, canManage, loading, error, pending, refetch, connect, setEnabled };
}
