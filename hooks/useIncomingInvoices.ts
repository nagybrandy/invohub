// hooks/useIncomingInvoices.ts
// Bejövő számlák: the stored supplier invoices (GET /api/nav/incoming) and the
// NAV sync (POST /api/nav/incoming, queryInvoiceDigest INBOUND).
import * as React from "react";
import { apiFetch } from "@/lib/api/client";

export type IncomingInvoiceRow = {
  id: string;
  supplierName: string;
  supplierTaxNumber: string | null;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  totalAmount: string;
  currency: string;
  status: string;
};

export function useIncomingInvoices() {
  const [invoices, setInvoices] = React.useState<IncomingInvoiceRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try {
      const data = await apiFetch<{ invoices: IncomingInvoiceRow[] }>("/api/nav/incoming");
      setInvoices(data.invoices);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Throws the ApiError (409 code / 502 navUnavailable) for the screen to translate. */
  const sync = React.useCallback(async (days?: number) => {
    const data = await apiFetch<{ synced: number; scanned: number; invoices: IncomingInvoiceRow[] }>("/api/nav/incoming", {
      method: "POST",
      body: JSON.stringify(days ? { days } : {}),
    });
    setInvoices(data.invoices);
    setError(false);
    return { synced: data.synced, scanned: data.scanned };
  }, []);

  return { invoices, loading, error, refresh, sync };
}
