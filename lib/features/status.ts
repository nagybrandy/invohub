// lib/features/status.ts
// The ONE source of truth for whether a feature is shipped. Unshipped features
// render only a "Hamarosan" chip and never per-plan values (see
// lib/billing/comparison.ts). Flip to "live" in the PR that passes the launch
// gate; tax/legal-gated features only with human sign-off.
export type FeatureStatus = "live" | "comingSoon" | "hidden";

export const FEATURE_STATUS = {
  developerApi: "live",
  bankMatching: "comingSoon",
  aiAssistant: "comingSoon",
  webshop: "comingSoon",
  /** Hungarian invoice for the subscription fee: tax/legal-gated. */
  subscriptionInvoice: "hidden",
} as const satisfies Record<string, FeatureStatus>;

export type FeatureKey = keyof typeof FEATURE_STATUS;
