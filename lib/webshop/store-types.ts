// lib/webshop/store-types.ts
// Persistence port for webshop connections and order links. The Postgres
// implementation lives in lib/webshop/store.ts; tests use an in-memory one.
import type { ReviewReason } from "@/lib/webshop/types";

export type LinkState = "processing" | "finalized" | "draft" | "discarded";

export type LinkRecord = {
  id: string;
  connectionId: string;
  userId: string;
  externalOrderId: string;
  externalOrderNumber: string | null;
  invoiceId: string | null;
  state: LinkState;
  reasons: ReviewReason[];
  /** ISO timestamp; also the optimistic-lock token for stale-claim takeover. */
  claimedAt: string;
  orderTotal?: string | null;
  currency?: string | null;
  paidAt?: string | null;
  createdAt?: string;
};

export type LinkPatch = Partial<{
  state: LinkState;
  invoiceId: string | null;
  reasons: ReviewReason[];
  orderSnapshot: unknown;
  orderTotal: number;
  currency: string;
  paidAt: Date | null;
}>;

export type ConnectionRecord = {
  id: string;
  userId: string;
  status: string;
  settings: { autoFinalize?: boolean; paymentTermDays?: number };
  createdAt: string;
};

export type LinkListFilter = {
  connectionId?: string;
  state?: LinkState;
  reason?: string;
  limit: number;
  offset: number;
};

export interface WebshopStore {
  touchConnection(
    id: string,
    touch: { mode: "live" | "test"; pluginVersion?: string; now: Date; orderReceived?: boolean }
  ): Promise<void>;
  /** INSERT ... ON CONFLICT DO NOTHING; true when this call inserted the claim. */
  claim(connectionId: string, userId: string, orderId: string, orderNumber: string | undefined, now: Date): Promise<boolean>;
  findLink(connectionId: string, orderId: string): Promise<LinkRecord | null>;
  /** Conditional UPDATE ... WHERE claimed_at = <seen>; false when another request won. */
  takeOverClaim(link: LinkRecord, now: Date): Promise<boolean>;
  /** Deletes a still-processing claim so the plugin's retry can run. */
  release(connectionId: string, orderId: string): Promise<void>;
  complete(link: LinkRecord, patch: LinkPatch): Promise<void>;
  list(userId: string, filter: LinkListFilter): Promise<{ items: LinkRecord[]; total: number }>;
}
