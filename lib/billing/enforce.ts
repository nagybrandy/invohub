// lib/billing/enforce.ts
// Server-side plan-limit check used at the issue/finalize choke points
// (upsertInvoice, createReceipt). With BILLING_ENFORCEMENT_ENABLED off it is a
// no-op that never touches the database, so behaviour is exactly as before.
import { billingEnforcementEnabled, canIssueDocument } from "@/lib/billing/entitlements";
import { PlanLimitReachedError } from "@/lib/billing/errors";
import { getBillingAccount } from "@/lib/billing/store";

export async function assertCanIssueDocument(userId: string, documentType: string): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  if (documentType === "storno" || documentType === "modify") return;
  const account = await getBillingAccount(userId);
  if (!account) return;
  const decision = canIssueDocument(account, documentType);
  if (!decision.allowed) throw new PlanLimitReachedError(decision.limit);
}

export { PlanLimitReachedError, planLimitResponse } from "@/lib/billing/errors";
