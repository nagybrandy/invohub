// lib/webshop/connection-status.ts
// Status chip derivation for a webshop connection (spec §10.1). Pure.
export type ConnectionDisplayStatus = "disabled" | "authError" | "pending" | "testMode" | "stale" | "active";

export type ConnectionStatusInput = {
  status: string;
  lastSeenAt: Date | null;
  lastSeenMode: string | null;
  lastAuthFailureAt: Date | null;
};

const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function deriveConnectionStatus(c: ConnectionStatusInput, now: Date): ConnectionDisplayStatus {
  if (c.status === "disabled") return "disabled";
  if (c.lastAuthFailureAt && (!c.lastSeenAt || c.lastAuthFailureAt.getTime() > c.lastSeenAt.getTime())) {
    return "authError";
  }
  if (c.status === "pending" || !c.lastSeenAt) return "pending";
  if (c.lastSeenMode === "test") return "testMode";
  if (now.getTime() - c.lastSeenAt.getTime() > STALE_AFTER_MS) return "stale";
  return "active";
}
