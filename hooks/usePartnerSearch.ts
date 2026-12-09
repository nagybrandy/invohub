// hooks/usePartnerSearch.ts
// The remote half of the composer's unified partner field (replaces
// useCompanySearch): GET /api/partners/search for the shared company
// directory and NAV (adószám). Own partners are filtered locally by the
// picker, so a failed / rate-limited / empty remote search never gets in the
// way of typing a partner by hand.
//   - no request under 3 characters;
//   - 300 ms debounce, the in-flight request is aborted on every new keystroke;
//   - a stale answer is ignored;
//   - remote hits are dropped by reset() (blur) and never persisted.
import * as React from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import type { PartnerResolveResponse, PartnerSearchGroup, PartnerSearchResponse } from "@/lib/partners/types";

export const PARTNER_SEARCH_DEBOUNCE_MS = 300;
export const PARTNER_SEARCH_MIN_CHARS = 3;

export type PartnerSearchStatus = "idle" | "loading" | "ready" | "rate_limited" | "error";

export function usePartnerSearch(query: string, enabled: boolean) {
  const [groups, setGroups] = React.useState<PartnerSearchGroup[]>([]);
  const [status, setStatus] = React.useState<PartnerSearchStatus>("idle");
  const [retryAfterSeconds, setRetryAfterSeconds] = React.useState(0);
  // Bumped by retry() to run the effect again for the same query.
  const [nonce, setNonce] = React.useState(0);
  // reset() parks the search for exactly this text until it changes or retry() runs.
  const [parkedQuery, setParkedQuery] = React.useState<string | null>(null);

  const q = query.trim();
  const active = enabled && q.length >= PARTNER_SEARCH_MIN_CHARS && parkedQuery !== q;

  React.useEffect(() => {
    if (!active) {
      setGroups([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setGroups([]);
    setStatus("loading");
    const timer = setTimeout(() => {
      apiFetch<PartnerSearchResponse>(`/api/partners/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((data) => {
          if (cancelled) return;
          setGroups(data.groups ?? []);
          setStatus("ready");
        })
        .catch((error: unknown) => {
          if (cancelled || (error as { name?: string } | null)?.name === "AbortError") return;
          if (error instanceof ApiError && error.status === 429) {
            const seconds = Number((error.body as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds);
            setRetryAfterSeconds(Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
            setGroups([]);
            setStatus("rate_limited");
            return;
          }
          setGroups([]);
          setStatus("error");
        });
    }, PARTNER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, active, nonce]);

  /** Search again (also used when the field regains focus). */
  const retry = React.useCallback(() => {
    setParkedQuery(null);
    setNonce((n) => n + 1);
  }, []);

  /** Drop remote hits (on blur); typing or retry() searches again. */
  const reset = React.useCallback(() => setParkedQuery(q), [q]);

  return { groups, status, retryAfterSeconds, retry, reset };
}

/**
 * POST /api/partners/resolve — the full address behind a city-only hit's
 * pickToken. Any failure is `null`; the caller then fills what the list had
 * (name + adószám) and leaves the address to the user.
 */
export async function resolvePartnerPick(pickToken: string): Promise<PartnerResolveResponse | null> {
  try {
    return await apiFetch<PartnerResolveResponse>("/api/partners/resolve", {
      method: "POST",
      body: JSON.stringify({ pickToken }),
    });
  } catch {
    return null;
  }
}
