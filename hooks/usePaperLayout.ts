// hooks/usePaperLayout.ts
// The composer's real invoice: POST /api/invoices/preview/layout with the
// unsaved draft, answered with the display list of the real PDF renderer
// (lib/invoices/paper/display-list.ts) that PaperCanvas replays. Modelled on
// useInvoicePdfPreview: the first request runs at once, later ones are
// debounced, a newer edit aborts the stale request, the last good list stays
// on screen while refreshing or after a failure, a hung request times out.
// The logo image is sent once per hash (`knownLogoHash`) and cached here.
import * as React from "react";
import { invoicePdfSourceKey, PDF_PREVIEW_TIMEOUT_MS } from "@/hooks/useInvoicePdfPreview";
import { getAuthBaseUrl } from "@/lib/auth-url";
import type { DisplayList } from "@/lib/invoices/paper/display-list";
import type { Invoice } from "@/lib/invoices/types";

export const PAPER_LAYOUT_DEBOUNCE_MS = 350;

export type PaperLayoutState = {
  /** The latest successful display list; kept while a refresh is in flight or after a failure. */
  list: DisplayList | null;
  /** data: URI of the logo the list's image ops refer to. */
  logoUri: string | null;
  /** A request is scheduled or in flight. */
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export function usePaperLayout(
  invoice: Invoice,
  { enabled = true, debounceMs = PAPER_LAYOUT_DEBOUNCE_MS }: { enabled?: boolean; debounceMs?: number } = {}
): PaperLayoutState {
  const key = invoicePdfSourceKey({ kind: "draft", invoice });
  const invoiceRef = React.useRef(invoice);
  invoiceRef.current = invoice;

  const [list, setList] = React.useState<DisplayList | null>(null);
  const [logo, setLogo] = React.useState<{ hash: string; dataUri: string } | null>(null);
  const [loading, setLoading] = React.useState(enabled);
  const [error, setError] = React.useState<string | null>(null);
  const [retryToken, setRetryToken] = React.useState(0);
  const logoRef = React.useRef(logo);
  logoRef.current = logo;
  const hasRendered = React.useRef(false);
  const lastSent = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    // An identical payload is never asked for twice (retry bypasses this).
    if (lastSent.current === `${key}#${retryToken}` && hasRendered.current) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    let timedOut = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
        setError("Layout preview timed out");
        setLoading(false);
      }, PDF_PREVIEW_TIMEOUT_MS);
      fetch(`${getAuthBaseUrl()}/api/invoices/preview/layout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoice: invoiceRef.current, knownLogoHash: logoRef.current?.hash }),
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error ?? response.statusText);
          }
          return (await response.json()) as DisplayList;
        })
        .then((next) => {
          clearTimeout(timeout);
          if (controller.signal.aborted) return;
          hasRendered.current = true;
          lastSent.current = `${key}#${retryToken}`;
          if (next.logo) setLogo(next.logo);
          setList(next);
          setError(null);
          setLoading(false);
        })
        .catch((e: unknown) => {
          clearTimeout(timeout);
          if (controller.signal.aborted || timedOut) return;
          setError(e instanceof Error && e.message ? e.message : "Layout preview failed");
          setLoading(false);
        });
    }, hasRendered.current ? debounceMs : 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [key, enabled, debounceMs, retryToken]);

  const retry = React.useCallback(() => setRetryToken((n) => n + 1), []);
  return { list, logoUri: logo?.dataUri ?? null, loading, error, retry };
}
