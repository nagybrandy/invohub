// lib/payments/online/status-key.ts
// The i18n key of the sentence that describes an issuer's online payment state.
import type { OnlinePaymentStatus } from "@/lib/payments/online/connect";

/** Which sentence describes the current state. */
export function onlinePaymentStateKey(status: OnlinePaymentStatus): string {
  if (!status.configured) return "onlinePayment.settings.notConfigured";
  if (!status.connected) return "onlinePayment.settings.notConnected";
  if (!status.chargesEnabled) return "onlinePayment.settings.pending";
  return status.enabled ? "onlinePayment.settings.active" : "onlinePayment.settings.off";
}
