// hooks/useBank.ts
// API-backed hooks for the bank statement screens (/api/bank/*).
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import type {
  BankAllocation,
  BankImportResult,
  BankStatusCounts,
  BankTransactionDetail,
  TxRow,
  TxStatus,
} from "@/lib/bank/client-types";

/** Needs-review count for the dashboard card. Errors collapse to 0 and never throw. */
export function useBankSummary() {
  const [needsReview, setNeedsReview] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try {
      const data = await apiFetch<{ needsReview: number; latestImportAt: string | null }>("/api/bank/summary");
      setNeedsReview(data.needsReview);
      setError(false);
    } catch {
      setNeedsReview(0);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  return { needsReview, loading, error, refresh };
}

export function useBankTransactions(status: TxStatus | undefined) {
  const [transactions, setTransactions] = React.useState<TxRow[]>([]);
  const [counts, setCounts] = React.useState<BankStatusCounts>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = status ? `status=${status}&limit=50` : "limit=50";
      const data = await apiFetch<{ transactions: TxRow[]; counts: BankStatusCounts }>(`/api/bank/transactions?${qs}`);
      setTransactions(data.transactions);
      setCounts(data.counts ?? {});
      setError(false);
    } catch {
      setTransactions([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [status]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  return { transactions, counts, loading, error, refresh };
}

export function useBankTransaction(id: string | undefined) {
  const [detail, setDetail] = React.useState<BankTransactionDetail | null>(null);
  const [loading, setLoading] = React.useState(Boolean(id));
  const [error, setError] = React.useState(false);

  // A response for an id that is no longer current must never be shown (it would put the
  // old item's candidates under the new transaction).
  const currentId = React.useRef(id);
  currentId.current = id;

  const refresh = React.useCallback(async () => {
    if (!id) {
      setDetail(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<BankTransactionDetail>(`/api/bank/transactions/${id}`);
      if (currentId.current !== id) return;
      setDetail(data);
      setError(false);
    } catch {
      if (currentId.current !== id) return;
      setDetail(null);
      setError(true);
    } finally {
      if (currentId.current === id) setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  return { detail, loading, error, refresh };
}

const post = (path: string, body: unknown) => apiFetch<unknown>(path, { method: "POST", body: JSON.stringify(body) });

/** Mutations. Each rethrows (callers show the error) and toggles `pending` meanwhile. */
export function useBankActions() {
  const [pending, setPending] = React.useState(false);

  const run = React.useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    setPending(true);
    try {
      return await fn();
    } finally {
      setPending(false);
    }
  }, []);

  return {
    pending,
    upload: (file: File | Blob) =>
      run(() => {
        const body = new FormData();
        body.append("file", file);
        return apiFetch<BankImportResult>("/api/bank/imports", { method: "POST", body });
      }),
    confirm: (transactionId: string, allocations: BankAllocation[]) =>
      run(() => post(`/api/bank/transactions/${transactionId}/confirm`, { allocations })),
    reject: (transactionId: string, invoiceId: string) =>
      run(() => post(`/api/bank/transactions/${transactionId}/reject`, { invoiceId })),
    ignore: (transactionId: string, reason?: string) =>
      run(() => post(`/api/bank/transactions/${transactionId}/ignore`, reason ? { reason } : {})),
    restore: (transactionId: string) => run(() => post(`/api/bank/transactions/${transactionId}/restore`, {})),
    undo: (matchId: string) => run(() => post(`/api/bank/matches/${matchId}/undo`, {})),
  };
}
