// app/api/bank/imports+api.ts
// POST: upload a statement (camt.053 XML or bank CSV, <= 5 MB), parse in memory,
// dedupe-insert, score, auto-confirm only exact unambiguous matches, queue the rest.
// GET: past imports. The uploaded bytes are never persisted.
import { track } from "@/lib/analytics/track";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { BANK_MAPPINGS, type BankId } from "@/lib/bank-import/csv";
import { importStatement, MAX_IMPORT_CHARS } from "@/lib/bank/reconcile";
import { assertCanUseFeature } from "@/lib/billing/enforce";
import { PlanFeatureNotIncludedError, planFeatureResponse } from "@/lib/billing/errors";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  // New statements need a plan with bank matching; reviewing what is already
  // imported stays available after a downgrade.
  try {
    await assertCanUseFeature(session.user.id, "bankMatching");
  } catch (error) {
    if (error instanceof PlanFeatureNotIncludedError) return planFeatureResponse(error);
    throw error;
  }

  let form: { get(name: string): unknown };
  try {
    form = (await request.formData()) as unknown as typeof form;
  } catch {
    return jsonResponse({ error: "unreadable_file", detail: "multipart form expected" }, 400);
  }
  const file = form.get("file") as { name?: string; size: number; text(): Promise<string> } | string | null;
  if (!file || typeof file === "string") {
    return jsonResponse({ error: "unreadable_file", detail: "file missing" }, 400);
  }
  if (file.size > MAX_BYTES) return jsonResponse({ error: "too_large" }, 400);
  const bankField = form.get("bank");
  const bank =
    typeof bankField === "string" && bankField in BANK_MAPPINGS ? (bankField as BankId) : undefined;

  try {
    const content = (await file.text()).slice(0, MAX_IMPORT_CHARS + 1);
    const result = await importStatement(
      session.user.id,
      { fileName: file.name ?? null, content, bank },
      deps
    );
    const format = /\.xml$/i.test(file.name ?? "") ? "camt053" : "csv";
    await track(
      "bank_import",
      { userId: session.user.id },
      { format, rowCount: result.counts.total, autoConfirmed: result.counts.autoConfirmed },
    );
    return jsonResponse(result, 201);
  } catch (e) {
    return bankErrorResponse(e);
  }
}

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  try {
    return jsonResponse({ imports: await deps.repo.listImports(session.user.id) });
  } catch (e) {
    return bankErrorResponse(e);
  }
}
