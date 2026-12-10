// hooks/useWebshopReview.ts
// Webshop drafts awaiting review (Invoices > Webshopból érkezett).
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import type { ReviewItem, ReviewList, ReviewRefundItem } from "@/lib/webshop/review";

export function useWebshopReview(reason?: string) {
  const [items, setItems] = React.useState<ReviewItem[]>([]);
  const [refunds, setRefunds] = React.useState<ReviewRefundItem[]>([]);
  const [canAct, setCanAct] = React.useState(false);
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
      const data = await apiFetch<ReviewList & { canAct?: boolean }>(`/api/webshop/review${query}`);
      setItems(data.items);
      setRefunds(data.refunds ?? []);
      setCounts(data.counts);
      setCanAct(data.canAct === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load webshop orders.");
    } finally {
      setLoading(false);
    }
  }, [reason]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const issue = React.useCallback(
    async (id: string) => {
      const result = await apiFetch<{ invoiceId: string; paidMarkFailed?: boolean }>(
        `/api/webshop/review/${id}/issue`,
        { method: "POST" },
      );
      await refresh();
      return result;
    },
    [refresh],
  );

  const discard = React.useCallback(
    async (id: string) => {
      await apiFetch(`/api/webshop/review/${id}/discard`, { method: "POST" });
      await refresh();
    },
    [refresh],
  );

  return { items, refunds, counts, canAct, loading, error, refresh, issue, discard };
}
