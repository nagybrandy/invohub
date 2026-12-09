// lib/payments/qr/common.ts
// Shared validation helpers and the typed error for bank-transfer QR payloads.

export type QrPayloadErrorCode =
  | "unsupported_currency"
  | "invalid_amount"
  | "invalid_iban"
  | "invalid_bic"
  | "missing_field"
  | "field_too_long"
  | "invalid_characters"
  | "invalid_validity"
  | "payload_too_large";

export class QrPayloadError extends Error {
  constructor(
    public readonly code: QrPayloadErrorCode,
    message: string
  ) {
    super(message);
    this.name = "QrPayloadError";
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]");

/** Free-text field: no control characters (LF/CR are the field separators), max `max` characters (code points). */
export function checkText(value: string | undefined | null, field: string, max: number, required: boolean): string {
  const v = (value ?? "").trim();
  if (!v) {
    if (required) throw new QrPayloadError("missing_field", `${field} megadása kötelező.`);
    return "";
  }
  if (CONTROL_CHARS.test(v)) throw new QrPayloadError("invalid_characters", `${field} érvénytelen karaktert tartalmaz.`);
  if ([...v].length > max) throw new QrPayloadError("field_too_long", `${field} legfeljebb ${max} karakter lehet.`);
  return v;
}

export function checkBic(value: string | undefined | null, required: boolean): string {
  const v = (value ?? "").replace(/\s+/g, "").toUpperCase();
  if (!v) {
    if (required) throw new QrPayloadError("missing_field", "A BIC megadása kötelező.");
    return "";
  }
  if (!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v)) {
    throw new QrPayloadError("invalid_bic", "Érvénytelen BIC.");
  }
  return v;
}

export function checkSize(payload: string, maxBytes: number): string {
  if (Buffer.byteLength(payload, "utf8") > maxBytes) {
    throw new QrPayloadError("payload_too_large", `A QR-tartalom meghaladja a ${maxBytes} bájtot.`);
  }
  return payload;
}
