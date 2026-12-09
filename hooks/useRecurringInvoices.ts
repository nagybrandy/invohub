// hooks/useRecurringInvoices.ts
// API-backed hook for the recurring-invoice screens (/api/invoices/recurring…).
// Mutations reject with the ApiError (its `code` / `body` drive the inline
// messages) and refresh the list on success.
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import type {
  CreateRecurringInput,
  MissedAction,
  MissedResolution,
  RecurringTemplate,
  UpdateRecurringInput,
} from "@/lib/recurring/client-types";

const BASE = "/api/invoices/recurring";

/** Create a schedule without loading the list (invoice list / detail entry points). */
export async function createRecurringTemplate(input: CreateRecurringInput): Promise<RecurringTemplate> {
  return (await apiFetch<{ template: RecurringTemplate }>(BASE, { method: "POST", body: JSON.stringify(input) })).template;
}

export function useRecurringInvoices() {
  const [templates, setTemplates] = React.useState<RecurringTemplate[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try {
      const data = await apiFetch<{ templates: RecurringTemplate[] }>(BASE);
      setTemplates(data.templates);
      setError(false);
    } catch {
      setTemplates([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const mutate = React.useCallback(
    async <T,>(path: string, init: RequestInit): Promise<T> => {
      const result = await apiFetch<T>(path, init);
      await refresh();
      return result;
    },
    [refresh]
  );

  const create = React.useCallback(
    async (input: CreateRecurringInput) =>
      (await mutate<{ template: RecurringTemplate }>(BASE, { method: "POST", body: JSON.stringify(input) })).template,
    [mutate]
  );

  const update = React.useCallback(
    async (id: string, patch: UpdateRecurringInput | { status: "paused" | "active" }) =>
      (await mutate<{ template: RecurringTemplate }>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify(patch) })).template,
    [mutate]
  );

  const pause = React.useCallback((id: string) => update(id, { status: "paused" }), [update]);
  const resume = React.useCallback((id: string) => update(id, { status: "active" }), [update]);

  const remove = React.useCallback(
    async (id: string) => {
      await mutate(`${BASE}/${id}`, { method: "DELETE" });
    },
    [mutate]
  );

  const resolveMissed = React.useCallback(
    (id: string, periodDates: string[], action: MissedAction) =>
      mutate<MissedResolution>(`${BASE}/${id}/missed`, { method: "POST", body: JSON.stringify({ periodDates, action }) }),
    [mutate]
  );
  const createMissed = React.useCallback((id: string, periodDates: string[]) => resolveMissed(id, periodDates, "create"), [resolveMissed]);
  const dismissMissed = React.useCallback((id: string, periodDates: string[]) => resolveMissed(id, periodDates, "dismiss"), [resolveMissed]);

  return { templates, loading, error, refresh, create, update, pause, resume, remove, createMissed, dismissMissed };
}
