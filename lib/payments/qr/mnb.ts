// lib/payments/qr/mnb.ts
// MNB "QR-kód útmutató" v001 (2019-07-12) HCT payload: a beneficiary-generated
// QR the payer scans to initiate an instant (HUF) transfer.
// Design doc: docs/plans/2026-12-05-invoice-payment-page.md §4.1.
//
// 17 fields, UTF-8, every field (including the last) followed by LF, <= 345 bytes.
import { isValidIban, toIbanFromAnyAccount, IbanError } from "../iban";
import { checkBic, checkSize, checkText, QrPayloadError } from "./common";

export { QrPayloadError } from "./common";
export type { QrPayloadErrorCode } from "./common";

export const MNB_QR_MAX_BYTES = 345;
const MAX_AMOUNT_DIGITS = 12;

export interface MnbQrInput {
  /** Beneficiary BIC (8 or 11 chars). */
  // UNVERIFIED: doc §4.1 — "kötelező" per the hubipe/QrPaymentHU reading, not confirmed against the MNB PDF table 2.
  beneficiaryBic: string;
  beneficiaryName: string;
  /** IBAN, or a Hungarian 16/24-digit account number (converted to a HU IBAN). */
  account: string;
  /** Whole forints. */
  amountHuf: number;
  /** Payment reference ("közlemény"), typically the invoice number. */
  reference: string;
  /** Optional end of validity; formatted in Europe/Budapest. */
  validUntil?: Date;
  /** Only HUF is supported; anything else throws. */
  currency?: string;
  /** Clock for the validity check; defaults to the current time. Injectable for tests. */
  now?: Date;
}

function budapestParts(d: Date): { stamp: string; offsetHours: number } {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(d)) p[part.type] = part.value;
  const stamp = `${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}`;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offsetHours = Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 3_600_000);
  return { stamp, offsetHours };
}

function formatValidity(d: Date | undefined, now: Date): string {
  if (d === undefined) return "";
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    throw new QrPayloadError("invalid_validity", "Érvénytelen érvényességi időpont.");
  }
  if (d.getTime() <= now.getTime()) {
    throw new QrPayloadError("invalid_validity", "Az érvényességi időpont nem lehet a múltban.");
  }
  const { stamp, offsetHours } = budapestParts(d);
  // UNVERIFIED: doc §4.1 — "+<óra-offset>" rendered as "+1"/"+2" (no zero padding, no minutes), from the reference implementation's example.
  return `${stamp}+${offsetHours}`;
}

export function buildMnbQrPayload(input: MnbQrInput): string {
  if (input.currency !== undefined && input.currency !== "HUF") {
    throw new QrPayloadError("unsupported_currency", "Az MNB QR csak HUF-ot támogat.");
  }
  if (!Number.isSafeInteger(input.amountHuf) || input.amountHuf <= 0 || String(input.amountHuf).length > MAX_AMOUNT_DIGITS) {
    throw new QrPayloadError("invalid_amount", "Az összeg pozitív egész forint kell legyen (max 12 számjegy).");
  }

  const bic = checkBic(input.beneficiaryBic, true);
  const name = checkText(input.beneficiaryName, "A kedvezményezett neve", 70, true);
  const reference = checkText(input.reference, "A közlemény", 70, false);

  let iban: string;
  try {
    iban = toIbanFromAnyAccount(input.account);
  } catch (e) {
    if (e instanceof IbanError) throw new QrPayloadError("invalid_iban", e.message);
    throw e;
  }
  // The MNB format carries a Hungarian account only.
  // UNVERIFIED: doc §4.1 — field 6 is "HU IBAN (28)"; non-HU IBANs rejected per the reference implementation.
  if (!iban.startsWith("HU") || !isValidIban(iban)) {
    throw new QrPayloadError("invalid_iban", "Az MNB QR magyar IBAN-t igényel.");
  }

  const fields = [
    "HCT",
    "001",
    "1",
    bic,
    name,
    iban,
    `HUF${input.amountHuf}`,
    formatValidity(input.validUntil, input.now ?? new Date()),
    "", // 9 payment situation id (optional)
    reference, // 10 közlemény
    "", // 11 shop id
    "", // 12 merchant device id
    "", // 13 receipt id
    "", // 14 payer id
    "", // 15 payee internal id
    "", // 16 loyalty id
    "", // 17 NAV check code
  ];
  return checkSize(fields.map((f) => `${f}\n`).join(""), MNB_QR_MAX_BYTES);
}
