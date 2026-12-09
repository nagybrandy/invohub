// lib/webshop/permissions.ts
// Who may touch webshop connections. Enforced in the routes (not just hidden
// in the UI); accountant/viewer see the list read-only.
// TODO(owner): open question - may an accountant create/rotate/disable
// connections? Until decided, owner + admin only.
import type { WorkspaceRole } from "@/lib/workspaces/permissions";

export function canManageWebshopConnections(role: WorkspaceRole): boolean {
  return role === "owner" || role === "admin";
}

/** Issuing / discarding review drafts is normal invoice work: everyone but the read-only viewer. */
export function canReviewWebshopOrders(role: WorkspaceRole): boolean {
  return role !== "viewer";
}
