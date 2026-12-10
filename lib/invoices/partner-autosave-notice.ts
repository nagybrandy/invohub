// lib/invoices/partner-autosave-notice.ts
// Hand-off of the issue-time partner auto-save result from the composer (which
// gets it on the save response) to the invoice detail screen (post-issue
// screen), where the toast and the inline note render. In-memory, one-shot.
import type { PartnerAutoSaveChange } from "@/lib/clients/auto-save";
import type { Invoice } from "@/lib/invoices/types";

export type PartnerAutoSaveNotice = {
  kind: "created" | "updated";
  clientId: string;
  name: string;
  address: string;
  changed: PartnerAutoSaveChange[];
  /** TODO(owner): always false until the composer can mark a buyer private (spec §3.4). */
  private: boolean;
};

export function partnerAutoSaveNoticeFor(invoice: Invoice): PartnerAutoSaveNotice | null {
  const r = invoice.partnerAutoSave;
  if (!r || (r.action !== "created" && r.action !== "updated")) return null;
  const cityLine = [invoice.clientZipCode, invoice.clientCity].filter(Boolean).join(" ");
  return {
    kind: r.action,
    clientId: r.clientId,
    name: invoice.clientName,
    address: [cityLine, invoice.clientAddress].filter(Boolean).join(", "),
    changed: r.changed,
    private: false,
  };
}

let pending: { invoiceId: string; notice: PartnerAutoSaveNotice } | null = null;

export function rememberPartnerAutoSaveNotice(invoiceId: string, notice: PartnerAutoSaveNotice): void {
  pending = { invoiceId, notice };
}

export function takePartnerAutoSaveNotice(invoiceId: string): PartnerAutoSaveNotice | null {
  if (!pending || pending.invoiceId !== invoiceId) return null;
  const { notice } = pending;
  pending = null;
  return notice;
}
