// lib/invoices/e-invoice/download.ts
// Client side of GET /api/invoices/:id/e-invoice: fetch the UBL XML, hand it
// to the platform's save function, and turn a 422 into one readable sentence.
import type { TFunction } from "i18next";
import { getAuthBaseUrl } from "@/lib/auth-url";
import type { EInvoiceProblem } from "@/lib/invoices/e-invoice/ubl";

export type EInvoiceDownloadResult =
  | { ok: true }
  | { ok: false; code: "webOnly" | "failed" }
  | { ok: false; code: "incomplete"; problems: EInvoiceProblem[] };

type Deps = {
  fetchImpl?: typeof fetch;
  /** Returns false where nothing can be saved (native). */
  save: (filename: string, blob: Blob) => boolean;
  baseUrl?: string;
};

function filenameFrom(disposition: string | null, fallback: string): string {
  const match = disposition ? /filename="([^"]+)"/.exec(disposition) : null;
  return match?.[1] ?? fallback;
}

export async function downloadEInvoice(invoiceId: string, deps: Deps): Promise<EInvoiceDownloadResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const base = deps.baseUrl ?? getAuthBaseUrl();
  try {
    const response = await fetchImpl(`${base}/api/invoices/${encodeURIComponent(invoiceId)}/e-invoice`, {
      credentials: "include",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { code?: string; problems?: EInvoiceProblem[] };
      if (response.status === 422 && Array.isArray(body.problems)) {
        return { ok: false, code: "incomplete", problems: body.problems };
      }
      return { ok: false, code: "failed" };
    }
    const blob = await response.blob();
    const saved = deps.save(filenameFrom(response.headers.get("Content-Disposition"), "e-szamla.xml"), blob);
    return saved ? { ok: true } : { ok: false, code: "webOnly" };
  } catch {
    return { ok: false, code: "failed" };
  }
}

const PROBLEM_KEYS: Record<string, string> = {
  status: "notIssued",
  "seller.name": "sellerName",
  "seller.taxNumber": "sellerTaxNumber",
  "seller.address": "sellerAddress",
  "buyer.address": "buyerAddress",
  exchangeRate: "exchangeRate",
  referencedInvoiceNumber: "referencedInvoiceNumber",
};

function problemKey(problem: EInvoiceProblem): string {
  if (problem.code === "outOfScopeMixed") return "outOfScopeMixed";
  if (problem.field === "lineItems") return "lineItems";
  return PROBLEM_KEYS[problem.field] ?? "other";
}

/** The message to show for a failed download; null on success. */
export function eInvoiceDownloadMessage(t: TFunction, result: EInvoiceDownloadResult): string | null {
  if (result.ok) return null;
  if (result.code !== "incomplete") return t(`invoices.eInvoice.${result.code}`);
  const keys = Array.from(new Set(result.problems.map(problemKey)));
  const problems = keys.map((key) => t(`invoices.eInvoice.problems.${key}`)).join("; ");
  return t("invoices.eInvoice.incomplete", { problems });
}
