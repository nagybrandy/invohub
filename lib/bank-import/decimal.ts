// lib/bank-import/decimal.ts
// String-only decimal normalization (no float math) for bank amounts in
// Hungarian ("1 234,50") and international ("1,234.50") notation.

export type DecimalOptions = {
  /** Force the decimal separator; the other symbol is then a thousands mark. */
  decimalSeparator?: "," | ".";
};

/** Normalizes to `[-]digits[.digits]` or returns null when it is not a number. */
export function normalizeDecimal(raw: string, opts: DecimalOptions = {}): string | null {
  let s = raw.replace(/[\s  ]/g, "");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  // Drop a currency suffix/prefix (Ft, HUF, EUR, €, ...); other letters are junk.
  s = s.replace(/^(Ft|HUF|EUR|USD|GBP|[€$£])|(Ft|HUF|EUR|USD|GBP|[€$£])$/gi, "");
  if (s.endsWith("-") || s.endsWith("\u2212")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-") || s.startsWith("−")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const commas = (s.match(/,/g) ?? []).length;
  const dots = (s.match(/\./g) ?? []).length;
  let decimalChar: "," | "." | null;

  if (opts.decimalSeparator) {
    decimalChar = opts.decimalSeparator;
  } else if (commas && dots) {
    decimalChar = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
  } else if (commas) {
    decimalChar = commas === 1 ? "," : null;
  } else if (dots) {
    decimalChar = dots === 1 ? "." : null;
  } else {
    decimalChar = null;
  }

  let intPart = s;
  let fracPart = "";
  if (decimalChar) {
    const idx = s.lastIndexOf(decimalChar);
    // A forced separator may legitimately be absent.
    if (idx >= 0) {
      if ((s.match(decimalChar === "," ? /,/g : /\./g) ?? []).length > 1) return null;
      intPart = s.slice(0, idx);
      fracPart = s.slice(idx + 1);
    }
  }
  intPart = intPart.replace(/[.,]/g, "");
  if (/[.,]/.test(fracPart)) return null;
  if (intPart === "" && fracPart === "") return null;
  intPart = intPart.replace(/^0+(?=\d)/, "") || "0";
  const body = fracPart ? `${intPart}.${fracPart}` : intPart;
  const isZero = /^0(\.0*)?$/.test(body);
  return negative && !isZero ? `-${body}` : body;
}
