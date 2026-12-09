// hooks/useBillingActions.ts
// Checkout / portal hand-off to Stripe. Web only: native builds hide purchase
// buttons (app-store rules), so this never runs there.
import * as React from "react";
import { apiFetch, ApiError } from "@/lib/api/client";
import type { BillingInterval, PaidPlanId } from "@/lib/billing/plans";

type Options = {
  /** Navigates to the Stripe URL; defaults to window.location.assign. */
  redirect?: (url: string) => void;
  /** Called when checkout answered 409 alreadySubscribed (the portal opens instead). */
  onAlreadySubscribed?: () => void;
};

const defaultRedirect = (url: string) => {
  if (typeof window !== "undefined") window.location.assign(url);
};

export function useBillingActions({ redirect = defaultRedirect, onAlreadySubscribed }: Options = {}) {
  /** `checkout:<plan>:<interval>` or `portal` while a request is in flight. */
  const [pending, setPending] = React.useState<string | null>(null);
  const [error, setError] = React.useState(false);

  const go = React.useCallback(
    async (path: string, body: unknown): Promise<void> => {
      const res = await apiFetch<{ url?: string }>(path, { method: "POST", body: JSON.stringify(body) });
      if (!res?.url) throw new Error("noUrl");
      redirect(res.url);
    },
    [redirect]
  );

  const openPortal = React.useCallback(async () => {
    setPending("portal");
    setError(false);
    try {
      await go("/api/billing/portal", {});
    } catch {
      setError(true);
      setPending(null);
    }
  }, [go]);

  const startCheckout = React.useCallback(
    async (plan: PaidPlanId, interval: BillingInterval) => {
      setPending(`checkout:${plan}:${interval}`);
      setError(false);
      try {
        await go("/api/billing/checkout", { plan, interval });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.code === "alreadySubscribed") {
          onAlreadySubscribed?.();
          try {
            await go("/api/billing/portal", {});
          } catch {
            setError(true);
            setPending(null);
          }
          return;
        }
        setError(true);
        setPending(null);
      }
    },
    [go, onAlreadySubscribed]
  );

  return { pending, error, startCheckout, openPortal, clearError: () => setError(false) };
}
