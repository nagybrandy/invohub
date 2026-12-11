// lib/nav-receipt/xml-builder.ts
// Builds NAV eRECEIPT request XML against the published XSD
// (xsd/1.1/receipt_datareport/receipt-if-schema-v1.1.1.xsd) — see plan §1.2.
// Two request shapes, two requestId generators (do not mix them up):
//   - AuthTokenRequest: "legacy" shape, signed with requestSignature.
//   - CreateReceiptRequest: "business" shape, authorized via Bearer token
//     (see auth.ts / report.ts) — no signature inside the body itself.
import { sha512UpperHex } from "@/lib/nav/crypto";
import { escapeXml } from "@/lib/nav/xml-utils";

import { buildReceiptRequestSignature, newAuthRequestId, newServiceRequestId } from "./signature";
import { toTaxpayerId } from "./taxpayer";
import type { DailyReceiptReport, NavReceiptCredentials } from "./types";

const RECEIPT_NAMESPACE = "http://schemas.nav.gov.hu/NTCA/1.0/receipt";
// The request context and the auth block are NTCA common types, in their own
// namespaces (XSD v1.1.1 imports common/service and common/authservice; spec
// v1.3 §5.1/§5.2 examples). Emitting them unprefixed puts them in the receipt
// namespace, which fails schema validation at NAV.
const SERVICE_NAMESPACE = "http://schemas.nav.gov.hu/NTCA/2.0/common/service";
const AUTHSERVICE_NAMESPACE = "http://schemas.nav.gov.hu/NTCA/2.0/common/authservice";
const XSI_NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";

export function buildAuthTokenXml(credentials: NavReceiptCredentials): string {
  const requestId = newAuthRequestId();
  const timestamp = new Date();
  const passwordHash = sha512UpperHex(credentials.technicalPassword);
  const requestSignature = buildReceiptRequestSignature({
    requestId,
    timestamp,
    signKey: credentials.signingKey,
  });
  const taxNumber = toTaxpayerId(credentials.taxNumber);

  return `<?xml version="1.0" encoding="UTF-8"?>
<AuthTokenRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}" xmlns:auth="${AUTHSERVICE_NAMESPACE}">
  <srv:context>
    <srv:requestId>${escapeXml(requestId)}</srv:requestId>
    <srv:timestamp>${timestamp.toISOString()}</srv:timestamp>
  </srv:context>
  <auth:auth>
    <auth:login>${escapeXml(credentials.technicalUser)}</auth:login>
    <auth:passwordHash cryptoType="SHA-512">${passwordHash}</auth:passwordHash>
    <auth:taxNumber>${escapeXml(taxNumber)}</auth:taxNumber>
    <auth:requestSignature cryptoType="SHA3-512">${requestSignature}</auth:requestSignature>
  </auth:auth>
  <auth:requestVersion>1.0</auth:requestVersion>
  <auth:headerVersion>1.0</auth:headerVersion>
</AuthTokenRequest>`;
}

function assertHuf(report: DailyReceiptReport, fn: string) {
  // Non-HUF receipts are never reported: InvoHub stores no exchange rate,
  // and exchangeRate is a required (nillable) field — inventing a rate
  // would put a wrong figure into a mandatory NAV filing (plan §1.3).
  if (report.currency !== "HUF") {
    throw new Error(
      `${fn} only builds HUF reports — got currency "${report.currency}". ` +
        "Non-HUF receipt days must be refused, not guessed (plan §1.3)."
    );
  }
}

function contextXml(): string {
  return `  <srv:context>
    <srv:requestId>${escapeXml(newServiceRequestId())}</srv:requestId>
    <srv:timestamp>${new Date().toISOString()}</srv:timestamp>
  </srv:context>`;
}

/** The day's figures, from `currency` to `numberOfModifyingDocument` (same order in create and modify). */
function reportFiguresXml(report: DailyReceiptReport): string {
  const vatCategoryXml = report.vatCategoryItems
    .map(
      (item) => `      <vatCategory>
        <vat>${escapeXml(item.vat)}</vat>
        <saleDocument>${item.saleDocument.toFixed(2)}</saleDocument>
        <modifyingDocument>${item.modifyingDocument.toFixed(2)}</modifyingDocument>
      </vatCategory>`
    )
    .join("\n");
  return `  <currency>${escapeXml(report.currency)}</currency>
  <exchangeRate xsi:nil="true"/>
  <vatCategoryItems>
${vatCategoryXml}
  </vatCategoryItems>
  <total>${report.total.toFixed(2)}</total>
  <numberOfSaleDocument>${report.numberOfSaleDocument}</numberOfSaleDocument>
  <numberOfModifyingDocument>${report.numberOfModifyingDocument}</numberOfModifyingDocument>`;
}

export function buildCreateReceiptXml(report: DailyReceiptReport): string {
  assertHuf(report, "buildCreateReceiptXml");
  const taxPayerId = toTaxpayerId(report.taxPayerId);

  return `<?xml version="1.0" encoding="UTF-8"?>
<CreateReceiptRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}" xmlns:xsi="${XSI_NAMESPACE}">
${contextXml()}
  <taxPayerId>${escapeXml(taxPayerId)}</taxPayerId>
  <issuingSoftware>
    <name>${escapeXml(report.issuingSoftwareName)}</name>
  </issuingSoftware>
  <applicableDate>${escapeXml(report.applicableDate)}</applicableDate>
  <serialNumber>${escapeXml(report.serialNumber)}</serialNumber>
${reportFiguresXml(report)}
</CreateReceiptRequest>`;
}

/** NAV's id of a receipt data report (XSD ReceiptIdentifierType). */
export const NAV_RECEIPT_REPORT_ID_PATTERN = /^[0-9]{8}_[0-9]{8}_[0-9]+$/;

function assertReportId(id: string) {
  if (!NAV_RECEIPT_REPORT_ID_PATTERN.test(id) || id.length > 50) {
    throw new Error(`Not a NAV receipt report id: "${id}".`);
  }
}

/**
 * ModifyReceiptRequest (spec v1.3 §2.1.5): replaces the report `id` with the
 * day's full new figures. NAV records a new report (new id) and invalidates
 * the old one; a report can be modified only once (its successor can be). No
 * serialNumber here (XSD ModifyReceiptRequestType).
 */
export function buildModifyReceiptXml(id: string, report: DailyReceiptReport): string {
  assertHuf(report, "buildModifyReceiptXml");
  assertReportId(id);
  const taxPayerId = toTaxpayerId(report.taxPayerId);

  return `<?xml version="1.0" encoding="UTF-8"?>
<ModifyReceiptRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}" xmlns:xsi="${XSI_NAMESPACE}">
${contextXml()}
  <id>${escapeXml(id)}</id>
  <taxPayerId>${escapeXml(taxPayerId)}</taxPayerId>
  <issuingSoftware>
    <name>${escapeXml(report.issuingSoftwareName)}</name>
  </issuingSoftware>
  <applicableDate>${escapeXml(report.applicableDate)}</applicableDate>
${reportFiguresXml(report)}
</ModifyReceiptRequest>`;
}

/** InvalidateReceiptRequest (spec v1.3 §2.1.6): technical invalidation of the report `id`. */
export function buildInvalidateReceiptXml(id: string, taxNumber: string): string {
  assertReportId(id);
  return `<?xml version="1.0" encoding="UTF-8"?>
<InvalidateReceiptRequest xmlns="${RECEIPT_NAMESPACE}" xmlns:srv="${SERVICE_NAMESPACE}">
${contextXml()}
  <id>${escapeXml(id)}</id>
  <taxPayerId>${escapeXml(toTaxpayerId(taxNumber))}</taxPayerId>
</InvalidateReceiptRequest>`;
}
