// hooks/useBillingStatus.ts
// GET /api/billing/status for the subscription screen, composer chip and
// dashboard card. `poll` is for the return from Stripe (webhook lag).
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import type { BillingStatus } from "@/lib/billing/view";

const load = () => apiFetch<BillingStatus>("/api/billing/status", { cache: "no-store" });

export type PollOptions = { until: (s: BillingStatus) => boolean; everyMs: number; maxMs: number };

export function useBillingStatus(options: { skip?: boolean } = {}) {
  const [status, setStatus] = React.useState<BillingStatus | null>(null);
  const [loading, setLoading] = React.useState(!options.skip);
  const [error, setError] = React.useState<string | null>(null);
  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refetch = React.useCallback(async (): Promise<BillingStatus | null> => {
    try {
      const next = await load();
      if (alive.current) {
        setStatus(next);
        setError(null);
      }
      return next;
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "Failed to load subscription.");
      return null;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!options.skip) void refetch();
  }, [refetch, options.skip]);

  /** Refetch every `everyMs` until `until` holds or `maxMs` passed. Resolves whether it held. */
  const poll = React.useCallback(
    async ({ until, everyMs, maxMs }: PollOptions): Promise<boolean> => {
      let waited = 0;
      while (waited < maxMs && alive.current) {
        await new Promise((r) => setTimeout(r, everyMs));
        waited += everyMs;
        const next = await refetch();
        if (next && until(next)) return true;
      }
      return false;
    },
    [refetch]
  );

  return { status, loading, error, refetch, poll };
}
