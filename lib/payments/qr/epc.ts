// lib/payments/qr/epc.ts
// EPC069-12 v3.0 (2022-09-13) "BCD" SEPA credit transfer QR payload.
// Design doc: docs/plans/2026-12-05-invoice-payment-page.md §4.2.
//
// LF-separated, UTF-8, <= 331 bytes, no separator after the last populated element.
import { isValidIban, normalizeIban } from "../iban";
import { checkBic, checkSize, checkText, QrPayloadError } from "./common";

export const EPC_QR_MAX_BYTES = 331;

// SEPA scheme countries (EU/EEA + CH, GB, MC, SM, AD, VA, ME).
// UNVERIFIED: doc §4.2 — list from general knowledge of the EPC register; recheck against the current EPC list of SEPA scheme countries.
const SEPA_COUNTRIES = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MC NL NO PL PT RO SM SK SI ES SE CH GB AD VA ME".split(" ")
);

// Latin-script letters, digits, space and a conservative punctuation set.
// UNVERIFIED: doc §4.2 — EPC069-12 allows a Latin UTF-8 subset; this is a stricter approximation.
const EPC_TEXT = /^[\p{Script=Latin}\p{Nd} /\-?:().,'+&_#@!%*=;]*$/u;

function checkEpcText(value: string | undefined, field: string, max: number, required: boolean): string {
  const v = checkText(value, field, max, required);
  if (!EPC_TEXT.test(v)) {
    throw new QrPayloadError("invalid_characters", `${field} az EPC QR-ban nem engedélyezett karaktert tartalmaz.`);
  }
  return v;
}

export interface EpcQrInput {
  beneficiaryName: string;
  iban: string;
  /** Optional in the BCD v002 format inside the EEA. */
  bic?: string;
  /** Euro amount, 0.01–999999999.99, at most two decimals. Omit for an open amount. */
  amountEur?: number;
  /** Unstructured remittance information (max 140), typically the invoice number. */
  reference?: string;
  /** Only EUR is supported; anything else throws. */
  currency?: string;
}

export function buildEpcQrPayload(input: EpcQrInput): string {
  if (input.currency !== undefined && input.currency !== "EUR") {
    throw new QrPayloadError("unsupported_currency", "Az EPC QR csak EUR-t támogat.");
  }

  let amount = "";
  if (input.amountEur !== undefined) {
    const cents = Math.round(input.amountEur * 100);
    if (
      !Number.isFinite(input.amountEur) ||
      Math.abs(input.amountEur * 100 - cents) > 1e-6 ||
      cents < 1 ||
      cents > 99_999_999_999
    ) {
      throw new QrPayloadError("invalid_amount", "Az összeg 0,01 és 999999999,99 EUR között lehet, legfeljebb 2 tizedessel.");
    }
    amount = `EUR${(cents / 100).toFixed(2)}`;
  }

  const bic = checkBic(input.bic, false);
  const name = checkEpcText(input.beneficiaryName, "A kedvezményezett neve", 70, true);
  const reference = checkEpcText(input.reference, "A közlemény", 140, false);

  const iban = normalizeIban(input.iban ?? "");
  if (!isValidIban(iban) || iban.length > 34 || !SEPA_COUNTRIES.has(iban.slice(0, 2))) throw new QrPayloadError("invalid_iban", "Érvénytelen IBAN.");

  const elements = [
    "BCD",
    "002", // UNVERIFIED: doc §4.2 — v002 (BIC optional in EEA) chosen over 001; later EPC versions unchecked.
    "1",
    "SCT",
    bic,
    name,
    iban,
    amount,
    "", // purpose
    "", // structured reference (RF)
    reference,
    "", // beneficiary-to-originator info
  ];
  let end = elements.length;
  while (end > 7 && elements[end - 1] === "") end--; // keep through IBAN at minimum
  return checkSize(elements.slice(0, end).join("\n"), EPC_QR_MAX_BYTES);
}
