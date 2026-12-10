// hooks/useWebshopConnections.ts
// Webshop connections (Settings > Webshop kapcsolatok). The one-time secret is
// returned from create/rotate to the caller and deliberately NOT kept in state.
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import type { ConnectionView } from "@/lib/webshop/connections";

export type NewConnectionInput = { platform: string; name: string; shopUrl: string };
export type CreatedConnection = { connectionId: string; publicKey: string; secretKey: string };
export type RotatedKey = { publicKey: string; secretKey: string };

export function useWebshopConnections() {
  const [connections, setConnections] = React.useState<ConnectionView[]>([]);
  const [canManage, setCanManage] = React.useState(false);
  const [shopifyConnect, setShopifyConnect] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ connections: ConnectionView[]; canManage?: boolean; shopifyConnect?: boolean }>("/api/webshop/connections");
      setConnections(data.connections);
      setCanManage(data.canManage === true);
      setShopifyConnect(data.shopifyConnect === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load webshop connections.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const create = React.useCallback(
    async (input: NewConnectionInput) => {
      const created = await apiFetch<CreatedConnection>("/api/webshop/connections", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await refresh();
      return created;
    },
    [refresh],
  );

  const rotate = React.useCallback(
    async (id: string) => {
      const key = await apiFetch<RotatedKey>(`/api/webshop/connections/${id}/rotate-key`, { method: "POST" });
      await refresh();
      return key;
    },
    [refresh],
  );

  const disconnect = React.useCallback(
    async (id: string) => {
      await apiFetch(`/api/webshop/connections/${id}`, { method: "DELETE" });
      await refresh();
    },
    [refresh],
  );

  return { connections, canManage, shopifyConnect, loading, error, refresh, create, rotate, disconnect };
}
