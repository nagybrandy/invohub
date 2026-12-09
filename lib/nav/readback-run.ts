// lib/nav/readback-run.ts
// Orchestrates the NAV read-back for one outgoing invoice: for a submission
// NAV reports DONE, queryInvoiceData (OUTBOUND, by invoice number), decode the
// stored InvoiceData and diff its key fields against the XML we would send
// for the invoice today. The verdict is stored on the nav_submission row.
// Failures are returned, never thrown, and never change the submission status.
import { getCompanyByUserId } from "@/lib/companies/service";
import type { Invoice } from "@/lib/invoices/types";
import { getNavClient } from "@/lib/nav/client";
import { isNavEnvironment, type NavEnvironment } from "@/lib/nav/environment";
import { compareNavReadback, summarizeNavInvoiceXml, type NavReadbackDiffEntry } from "@/lib/nav/readback";
import { resolveNavCredentials } from "@/lib/nav/resolve-credentials";
import { listNavSubmissionRecords, recordNavReadback } from "@/lib/nav/submission-store";
import { buildNavInvoiceXmlForSubmission } from "@/lib/nav/submit-outgoing";

export type NavReadbackStatus = "match" | "mismatch" | "not_found";

export type NavReadbackOutcome =
  | { kind: "checked"; status: NavReadbackStatus; diffs: NavReadbackDiffEntry[] }
  | { kind: "notDone" }
  | { kind: "unsupported" }
  | { kind: "failed"; error: string };

export async function runNavReadback(userId: string, invoice: Invoice): Promise<NavReadbackOutcome> {
  const submission = (await listNavSubmissionRecords(invoice.id)).find((row) => !!row.transactionId);
  if (!submission || submission.status.toLowerCase() !== "done" || !invoice.invoiceNumber) {
    return { kind: "notDone" };
  }
  // The demo simulator keeps no stored invoices, so there is nothing to read.
  if (submission.mode === "demo") return { kind: "unsupported" };

  try {
    const company = await getCompanyByUserId(userId);
    const mode: NavEnvironment = isNavEnvironment(submission.mode) ? submission.mode : (company?.navEnvironment ?? "demo");
    const client = getNavClient(mode);
    const credentials = mode === "demo" ? null : resolveNavCredentials(company);
    const result = await client.queryInvoiceData(credentials, invoice.invoiceNumber);

    if (!result.found) {
      await recordNavReadback(submission.id, { status: "not_found", diffs: [] });
      return { kind: "checked", status: "not_found", diffs: [] };
    }

    const actual = summarizeNavInvoiceXml(result.invoiceDataXml);
    if (!actual) throw new Error("A NAV által visszaadott számlaadat nem értelmezhető.");
    const expected = summarizeNavInvoiceXml(await buildNavInvoiceXmlForSubmission(userId, invoice, company));
    if (!expected) throw new Error("A saját számla XML nem értelmezhető.");

    const comparison = compareNavReadback(expected, actual);
    const status: NavReadbackStatus = comparison.matches ? "match" : "mismatch";
    await recordNavReadback(submission.id, { status, diffs: comparison.diffs });
    return { kind: "checked", status, diffs: comparison.diffs };
  } catch (error) {
    return { kind: "failed", error: error instanceof Error ? error.message : "NAV visszaolvasás sikertelen." };
  }
}
