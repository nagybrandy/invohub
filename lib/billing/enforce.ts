// lib/billing/enforce.ts
// Server-side plan-limit check used at the issue/finalize choke points
// (upsertInvoice, createReceipt). With BILLING_ENFORCEMENT_ENABLED off it is a
// no-op that never touches the database, so behaviour is exactly as before.
import { billingEnforcementEnabled, canIssueDocument, canUse } from "@/lib/billing/entitlements";
import { PlanFeatureNotIncludedError, PlanLimitReachedError, type PlanFeature } from "@/lib/billing/errors";
import { getBillingAccount, referencedDocumentIssued } from "@/lib/billing/store";

type Tx = Parameters<typeof getBillingAccount>[2];

export type IssueCheckOptions = {
  /** The issuing transaction: the account is locked and counted on it, so concurrent issues cannot overshoot. */
  tx?: Tx;
  /** originalInvoiceId (storno) / modifiesInvoiceId (helyesbítő). */
  referencedDocumentId?: string | null;
};

export async function assertCanIssueDocument(userId: string, documentType: string, options: IssueCheckOptions = {}): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  let effectiveType = documentType;
  if (documentType === "storno" || documentType === "modify") {
    // Legally mandatory corrections are exempt ONLY when they really correct
    // an issued document of this account; anything else is counted like a
    // normal document so the exemption cannot be used to bypass the limit.
    const exempt = options.referencedDocumentId ? await referencedDocumentIssued(userId, options.referencedDocumentId, options.tx) : false;
    if (exempt) return;
    effectiveType = "invoice";
  }
  const account = await getBillingAccount(userId, undefined, options.tx);
  if (!account) return;
  const decision = canIssueDocument(account, effectiveType);
  if (!decision.allowed) throw new PlanLimitReachedError(decision.limit);
}

/**
 * Refuses (PlanFeatureNotIncludedError, 402) when the account's plan does not
 * include the feature. No-op without a database call while enforcement is
 * off; fails open when the account row is missing, like the document check.
 */
export async function assertCanUseFeature(userId: string, feature: PlanFeature): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  const account = await getBillingAccount(userId);
  if (!account) return;
  if (!canUse(account, feature)) throw new PlanFeatureNotIncludedError(feature);
}

export { PlanFeatureNotIncludedError, PlanLimitReachedError, planFeatureResponse, planLimitResponse } from "@/lib/billing/errors";
