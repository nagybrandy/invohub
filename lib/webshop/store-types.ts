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
  /** Last post-draft failure; a retry resumes from invoiceId instead of re-creating. */
  lastError?: string | null;
  orderTotal?: string | null;
  currency?: string | null;
  paidAt?: string | null;
  createdAt?: string;
  refundState?: string;
  refundPayload?: unknown;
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
  /** Shop display name (set by the store; optional for in-memory test stores). */
  name?: string;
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
  /** INSERT ... ON CONFLICT DO NOTHING; returns the inserted (owned) link, or null when it already existed. */
  claim(connectionId: string, userId: string, orderId: string, orderNumber: string | undefined, now: Date): Promise<LinkRecord | null>;
  findLink(connectionId: string, orderId: string): Promise<LinkRecord | null>;
  /** Conditional UPDATE ... WHERE claimed_at = <seen>; returns the newly owned link, null when another request won. */
  takeOverClaim(link: LinkRecord, now: Date): Promise<LinkRecord | null>;
  /**
   * Compare-and-set on claimedAt (ownership) AND invoice_id IS NULL: deletes a
   * still-processing claim that never produced an invoice. Never deletes a
   * newer owner's claim, nor one that already holds an invoice.
   */
  release(link: LinkRecord): Promise<void>;
  /** Persists the draft invoice id right after creation. False = claim was lost. */
  attachInvoice(link: LinkRecord, invoiceId: string): Promise<boolean>;
  /** Records a post-draft failure on the link (claim kept). False = claim was lost. */
  recordError(link: LinkRecord, message: string): Promise<boolean>;
  /** Final write, compare-and-set on claimedAt. False = claim was lost. */
  complete(link: LinkRecord, patch: LinkPatch): Promise<boolean>;
  list(userId: string, filter: LinkListFilter): Promise<{ items: LinkRecord[]; total: number }>;
}
