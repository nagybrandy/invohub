// lib/nav-receipt/issuing-software.ts
// NAV eRECEIPT spec v1.3 §2.1.3 point 2: the issuingSoftware/name sent in a
// CreateReceiptRequest must first be registered for the taxpayer via
// /issuing-software/create (§2.1.7). §2.1.8 /issuing-software/list returns
// what is already registered. ensureIssuingSoftware() does list → create if
// missing, once per (environment, taxpayer, name) per process, so the user
// never has to register the name by hand.
import { escapeXml } from "@/lib/nav/xml-utils";

import { getReceiptBaseUrl } from "./environment";
import { parseNavReceiptResponse } from "./response";
import { newServiceRequestId } from "./signature";
import { toTaxpayerId } from "./taxpayer";
import type { NavReceiptEnvironment } from "./types";

const RECEIPT_NAMESPACE = "http://schemas.nav.gov.hu/NTCA/1.0/receipt";
const SERVICE_NAMESPACE = "http://schemas.nav.gov.hu/NTCA/2.0/common/service";

/** IssuingSoftwareNameType (XSD v1.1.1): 1–100 chars of this set. */
const NAME_PATTERN = /^[A-ZÁÉÍÓÖŐÚÜŰa-záéíóöőúüű0-9.\s\-@+_]{1,100}$/;

function context(): string {
  return `  <srv:context>
    <srv:requestId>${escapeXml(newServiceRequestId())}</srv:requestId>
    <srv:timestamp>${new Date().toISOString()}</srv:timestamp>
  </srv:context>`;
}

export function buildIssuingSoftwareListXml(taxNumber: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<IssuingSoftwareListRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}">
${context()}
  <taxPayerId>${escapeXml(toTaxpayerId(taxNumber))}</taxPayerId>
</IssuingSoftwareListRequest>`;
}

export function buildCreateIssuingSoftwareXml(taxNumber: string, name: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<CreateIssuingSoftwareRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}">
${context()}
  <taxPayerId>${escapeXml(toTaxpayerId(taxNumber))}</taxPayerId>
  <name>${escapeXml(name)}</name>
</CreateIssuingSoftwareRequest>`;
}

/** Every <name> (any namespace prefix) in an IssuingSoftwareListResponse. */
function listedNames(xml: string): string[] {
  return Array.from(xml.matchAll(/<(?:[\w-]+:)?name>([^<]*)<\/(?:[\w-]+:)?name>/g), (m) =>
    m[1].replace(/&amp;/g, "&").trim()
  );
}

const registered = new Set<string>();

export function clearIssuingSoftwareCache(): void {
  registered.clear();
}

export type EnsureIssuingSoftwareResult = { ok: true; created: boolean } | { ok: false; error: string };

function navError(status: number, body: string): string {
  const parsed = parseNavReceiptResponse(body);
  if (!parsed) return `HTTP ${status}: ${body.slice(0, 200)}`;
  return `${parsed.resultCode ?? status} ${parsed.message ?? "Unknown NAV error."}`.trim();
}

export async function ensureIssuingSoftware(
  name: string,
  taxNumber: string,
  token: string,
  env: NavReceiptEnvironment
): Promise<EnsureIssuingSoftwareResult> {
  if (!NAME_PATTERN.test(name)) {
    return {
      ok: false,
      error: `Issuing software name "${name}" does not match NAV's IssuingSoftwareNameType (letters, digits, space . - @ + _, max 100).`,
    };
  }
  const key = `${env}:${toTaxpayerId(taxNumber)}:${name}`;
  if (registered.has(key)) return { ok: true, created: false };

  const baseUrl = getReceiptBaseUrl(env);
  const headers = { "Content-Type": "application/xml", Authorization: `Bearer ${token}` };

  const listRes = await fetch(`${baseUrl}/issuing-software/list`, {
    method: "POST",
    headers,
    body: buildIssuingSoftwareListXml(taxNumber),
  });
  const listBody = await listRes.text();
  if (!listRes.ok) return { ok: false, error: `NAV issuing-software list failed: ${navError(listRes.status, listBody)}` };

  if (listedNames(listBody).includes(name)) {
    registered.add(key);
    return { ok: true, created: false };
  }

  const createRes = await fetch(`${baseUrl}/issuing-software/create`, {
    method: "POST",
    headers,
    body: buildCreateIssuingSoftwareXml(taxNumber, name),
  });
  const createBody = await createRes.text();
  if (!createRes.ok) {
    return { ok: false, error: `NAV issuing-software registration failed: ${navError(createRes.status, createBody)}` };
  }
  registered.add(key);
  return { ok: true, created: true };
}
