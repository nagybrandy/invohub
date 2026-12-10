// lib/nav-receipt/report.ts
import type {
  DailyReceiptReport,
  NavReceiptCredentials,
  NavReceiptEnvironment,
  NavReceiptSubmissionResult,
} from "./types";
import { authenticate } from "./auth";
import { getReceiptBaseUrl } from "./environment";
import { ensureIssuingSoftware } from "./issuing-software";
import { parseNavReceiptResponse } from "./response";
import { buildCreateReceiptXml, buildInvalidateReceiptXml, buildModifyReceiptXml } from "./xml-builder";

/** POSTs one business request with the Bearer token; reads `id` from the answer. */
async function postReceiptRequest(
  path: string,
  xml: string,
  token: string,
  env: NavReceiptEnvironment,
  what: string
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  const res = await fetch(`${getReceiptBaseUrl(env)}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/xml",
      Authorization: `Bearer ${token}`,
    },
    body: xml,
  });

  const body = await res.text();
  const parsed = parseNavReceiptResponse(body, ["id"]);

  if (!parsed) {
    return { ok: false, error: `NAV eNyugta ${what} failed (HTTP ${res.status}): ${body.slice(0, 200)}` };
  }
  const resultCode = parsed.resultCode ?? String(res.status);
  if (res.ok && (parsed.id || resultCode === "OK")) return { ok: true, id: parsed.id };
  const message = parsed.message ?? "Unknown NAV error.";
  return { ok: false, error: `${resultCode} ${message}`.trim() };
}

/**
 * Submits one `CreateReceiptRequest` (one currency-group day report) to NAV
 * eRECEIPT. Single attempt — no retry on a NAV-reported error (plan AC16).
 */
export async function submitReceiptDataReport(
  report: DailyReceiptReport,
  credentials: NavReceiptCredentials,
  env: NavReceiptEnvironment
): Promise<NavReceiptSubmissionResult> {
  const { token } = await authenticate(credentials, env);

  // The software name must be registered with NAV before a report names it.
  const software = await ensureIssuingSoftware(report.issuingSoftwareName, report.taxPayerId, token, env);
  if (!software.ok) return { ok: false, error: software.error };

  const result = await postReceiptRequest("/receipt/create", buildCreateReceiptXml(report), token, env, "submission");
  if (!result.ok) return result;
  if (!result.id) return { ok: false, error: "NAV eNyugta submission answered without a report id." };
  return { ok: true, reportId: result.id };
}

/**
 * Replaces an already accepted day report (`reportId`) with the day's new
 * figures (`/receipt/modify`, spec v1.3 §2.1.5). On success `reportId` is the
 * NEW report's id; NAV has invalidated the old one.
 */
export async function modifyReceiptDataReport(
  reportId: string,
  report: DailyReceiptReport,
  credentials: NavReceiptCredentials,
  env: NavReceiptEnvironment
): Promise<NavReceiptSubmissionResult> {
  const { token } = await authenticate(credentials, env);
  const software = await ensureIssuingSoftware(report.issuingSoftwareName, report.taxPayerId, token, env);
  if (!software.ok) return { ok: false, error: software.error };

  const result = await postReceiptRequest("/receipt/modify", buildModifyReceiptXml(reportId, report), token, env, "modification");
  if (!result.ok) return result;
  if (!result.id) return { ok: false, error: "NAV eNyugta modification answered without a report id." };
  return { ok: true, reportId: result.id };
}

/** Technically invalidates an accepted day report (`/receipt/invalidate`, spec v1.3 §2.1.6). */
export async function invalidateReceiptDataReport(
  reportId: string,
  credentials: NavReceiptCredentials,
  env: NavReceiptEnvironment
): Promise<NavReceiptSubmissionResult> {
  const { token } = await authenticate(credentials, env);
  const result = await postReceiptRequest(
    "/receipt/invalidate",
    buildInvalidateReceiptXml(reportId, credentials.taxNumber),
    token,
    env,
    "invalidation"
  );
  return result.ok ? { ok: true } : result;
}
