// lib/companies/logo-validation.ts
// Server-side validation of an uploaded company logo: type by magic bytes (the
// declared type / file name is never trusted), size cap, and a reject-on-sight
// SVG check. An SVG is never rewritten - it is either stored as uploaded or
// refused - so what was validated is exactly what is served.

export const LOGO_MAX_BYTES = 500 * 1024;

export type LogoMime = "image/png" | "image/jpeg" | "image/svg+xml";
export type LogoErrorCode = "empty" | "tooLarge" | "unsupportedType" | "unsafeSvg";

export type LogoValidation =
  | { ok: true; mime: LogoMime; size: number; dataUri: string }
  | { ok: false; code: LogoErrorCode };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buffer: Buffer, bytes: number[]): boolean {
  return buffer.length >= bytes.length && bytes.every((byte, i) => buffer[i] === byte);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16) || 0x20))
    .replace(/&#(\d+);?/g, (_m, d: string) => String.fromCodePoint(parseInt(d, 10) || 0x20))
    .replace(/&colon;/gi, ":")
    .replace(/&tab;|&newline;/gi, "");
}

const FORBIDDEN_ELEMENTS =
  /<\s*\/?\s*(script|foreignobject|iframe|embed|object|audio|video|canvas|link|meta|base|html|body)\b/i;

/** The SVG text when it is safe to store and serve, otherwise null. */
export function sanitizeSvg(text: string): string | null {
  const body = text.replace(/^﻿/, "");
  // DOCTYPE / ENTITY enable XXE and entity-expansion tricks; processing
  // instructions other than the XML prolog (e.g. xml-stylesheet) pull in code.
  if (/<!\s*(doctype|entity)/i.test(body)) return null;
  if (/<\?(?!xml\s)/i.test(body)) return null;
  if (FORBIDDEN_ELEMENTS.test(body)) return null;
  if (/<\s*(animate|set|animatetransform|animatemotion)\b/i.test(body) && /javascript|data:|vbscript/i.test(decodeEntities(body))) {
    return null;
  }
  // Event handler attributes: onload=, onclick = ...
  if (/[\s"'/]on[a-z]+\s*=/i.test(body)) return null;

  const decoded = decodeEntities(body);
  if (/[\s"'/]on[a-z]+\s*=/i.test(decoded)) return null;
  if (/(javascript|vbscript)\s*:/i.test(decoded.replace(/[\s\u0000-\u001f]/g, ""))) return null;

  // Only same-document fragment references: href / xlink:href must be "#id".
  const hrefRe = /(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const m of decoded.matchAll(hrefRe)) {
    const value = (m[1] ?? m[2] ?? "").trim();
    if (!value.startsWith("#")) return null;
  }
  if (/(?:xlink:)?href\s*=\s*[^\s"'>]/i.test(decoded)) return null; // unquoted value

  // CSS: no @import and no url() pointing anywhere but a local fragment.
  if (/@import/i.test(decoded)) return null;
  for (const m of decoded.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!(m[2] ?? "").trim().startsWith("#")) return null;
  }
  if (/expression\s*\(/i.test(decoded)) return null;

  if (!/<svg[\s>][\s\S]*<\/svg\s*>\s*$/i.test(body.trim()) && !/<svg[^>]*\/>\s*$/i.test(body.trim())) return null;
  return text;
}

function looksLikeSvg(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 1024).toString("utf8").replace(/^﻿/, "").trimStart();
  return (
    /^(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head) ||
    /^(<\?xml[\s\S]*?\?>\s*)?<!doctype\s+svg/i.test(head)
  );
}

export function validateLogoUpload(bytes: Buffer): LogoValidation {
  if (bytes.length === 0) return { ok: false, code: "empty" };
  if (bytes.length > LOGO_MAX_BYTES) return { ok: false, code: "tooLarge" };

  let mime: LogoMime;
  if (startsWith(bytes, PNG_SIGNATURE)) mime = "image/png";
  else if (startsWith(bytes, [0xff, 0xd8, 0xff])) mime = "image/jpeg";
  else if (looksLikeSvg(bytes)) {
    if (sanitizeSvg(bytes.toString("utf8")) === null) return { ok: false, code: "unsafeSvg" };
    mime = "image/svg+xml";
  } else return { ok: false, code: "unsupportedType" };

  return { ok: true, mime, size: bytes.length, dataUri: `data:${mime};base64,${bytes.toString("base64")}` };
}
