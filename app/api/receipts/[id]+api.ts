// app/api/receipts/[id]+api.ts
// Single receipt GET.
import { and, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { navReceiptSubmission } from "@/db/schema";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { getCompanyByUserId } from "@/lib/companies/service";
import { parseNavReceiptEnvironment } from "@/lib/nav-receipt/environment";
import { isNavReceiptBlockedReason } from "@/lib/receipts/nav-error-code";
import { getReceiptById } from "@/lib/receipts/service";
import { receiptReportDate } from "@/lib/receipts/report-date";

type Params = { id: string };

export async function GET(
  request: Request,
  { params }: { params?: Promise<Params> | Params }
) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();

    const id = await resolveIdParam(request, params);
    if (!id?.trim()) {
      return jsonResponse({ error: "Receipt id is required." }, 400);
    }

    const receipt = await getReceiptById(session.user.id, id);
    if (!receipt) return jsonResponse({ error: "Not found" }, 404);

    // Sztornó link: a cancelled original points at its sztornó and vice versa.
    // Looked up through getReceiptById, so it stays scoped to this account.
    const linkedId = receipt.stornoOfReceiptId ?? receipt.cancelledByReceiptId;
    const linked = linkedId ? await getReceiptById(session.user.id, linkedId) : null;
    const linkedReceipt = linked
      ? {
          id: linked.id,
          receiptNumber: linked.receiptNumber,
          relation: receipt.stornoOfReceiptId ? ("stornoOf" as const) : ("cancelledBy" as const),
        }
      : null;

    const comp = await getCompanyByUserId(session.user.id);
    const navMode = parseNavReceiptEnvironment(comp?.navEnvironment);

    // navReceiptSubmission has no currency column (deferred — see
    // docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md §6/§9), and one
    // (userId, reportDate) can hold both the HUF report's row and a blocked
    // non-HUF row (submit-nav+api.ts, lib/nav-receipt/daily-report-run.ts
    // write one of each at most). So a plain
    // "most recent row for this date" lookup can hand a HUF receipt's detail
    // screen a different currency group's blocked/failed row (or vice
    // versa). buildDailyReceiptReports only ever reports HUF groups and
    // blocks every non-HUF group with a stable reason code from
    // lib/receipts/nav-error-code.ts (never a translatable sentence), so
    // isNavReceiptBlockedReason(row.errorMessage) is a reliable, copy-proof
    // discriminator between the two kinds of row for the same reportDate.
    // Budapest calendar day — the same key the runner and the submit route write.
    const reportDate = receiptReportDate(receipt.issuedAt);
    const isHufReceipt = receipt.currency === "HUF";
    const submissionsForDate = await db
      .select()
      .from(navReceiptSubmission)
      .where(
        and(
          eq(navReceiptSubmission.userId, session.user.id),
          eq(navReceiptSubmission.reportDate, reportDate)
        )
      )
      .orderBy(desc(navReceiptSubmission.createdAt));
    const lastSubmission = submissionsForDate.find((row) =>
      isHufReceipt
        ? !isNavReceiptBlockedReason(row.errorMessage)
        : isNavReceiptBlockedReason(row.errorMessage)
    );

    return jsonResponse({
      receipt,
      linkedReceipt,
      navMode,
      navReportId: lastSubmission?.status === "submitted" ? lastSubmission.transactionId ?? null : null,
      navError: lastSubmission?.status === "failed" ? lastSubmission.errorMessage ?? null : null,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to load receipt.";
    return jsonResponse({ error: message }, 500);
  }
}
