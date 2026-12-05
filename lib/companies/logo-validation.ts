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


// ---------------------------------------------------------------------------
// Structural allow-list. The deny-list above is a first filter only; this walk
// is namespace-aware, so `<s:script>` (prefix bound to the SVG namespace) is the
// same element as `<script>` and is refused, and anything outside the SVG
// namespace is refused outright.
// ---------------------------------------------------------------------------
const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

const ALLOWED_ELEMENTS = new Set([
  "svg", "g", "defs", "symbol", "use", "title", "desc", "style",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "textPath",
  "linearGradient", "radialGradient", "stop", "pattern", "clipPath", "mask", "marker",
  "filter", "feBlend", "feColorMatrix", "feComposite", "feFlood", "feGaussianBlur", "feMerge", "feMergeNode", "feOffset",
]);

const ALLOWED_ATTRIBUTES = new Set([
  "id", "class", "style", "version", "viewBox", "preserveAspectRatio", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry",
  "fx", "fy", "fr", "width", "height", "d", "points", "transform", "transform-origin", "href",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
  "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity", "color", "display", "visibility", "overflow",
  "clip-path", "clip-rule", "mask", "filter", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
  "spreadMethod", "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits",
  "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
  "font-family", "font-size", "font-weight", "font-style", "font-variant", "text-anchor", "text-decoration", "letter-spacing",
  "word-spacing", "dominant-baseline", "alignment-baseline", "baseline-shift", "dx", "dy", "rotate", "textLength", "lengthAdjust",
  "startOffset", "method", "spacing", "shape-rendering", "text-rendering", "vector-effect", "paint-order", "mix-blend-mode",
  "isolation", "in", "in2", "result", "stdDeviation", "mode", "type", "values", "operator", "k1", "k2", "k3", "k4",
  "flood-color", "flood-opacity", "color-interpolation", "color-interpolation-filters", "filterUnits", "primitiveUnits",
  "dx", "dy", "role", "xmlns", "baseProfile", "enable-background", "xml:space", "xml:lang", "xlink:href",
]);

/** CSS with escapes resolved (`\69mport` -> `import`) and comments removed, for the CSS checks. */
export function decodeCssEscapes(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "�";
    })
    .replace(/\\(\r\n|\n|\r|\f)/g, "")
    .replace(/\\([^0-9a-fA-F])/g, "$1");
}

function cssIsSafe(css: string): boolean {
  const text = decodeCssEscapes(decodeEntities(css));
  if (/@import|@namespace|expression\s*\(|behaviou?r\s*:|-moz-binding|javascript\s*:|vbscript\s*:/i.test(text)) return false;
  for (const m of text.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!(m[2] ?? "").trim().startsWith("#")) return false;
  }
  return true;
}

type Scope = Record<string, string>;

function structureIsSafe(raw: string): boolean {
  // CDATA is only ever text (CSS); its content is checked as CSS below.
  const cdataTexts: string[] = [];
  let body = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?xml[\s\S]*?\?>/i, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, t: string) => {
      cdataTexts.push(t);
      return "";
    });
  if (/<!/.test(body) || /<\?/.test(body)) return false;
  body = body.trim();

  const tag = /<(\/?)([^\s/>!?]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack: Array<{ name: string; scope: Scope }> = [];
  let scope: Scope = {};
  let seenRoot = false;
  let last = 0;
  let inStyle = false;
  let styleText = "";

  const textBetween = (end: number, start: number) => body.slice(start, end);

  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const text = textBetween(m.index, last);
    if (inStyle) styleText += text;
    else if (/</.test(text)) return false;
    last = tag.lastIndex;

    const closing = m[1] === "/";
    const qname = m[2]!;
    const attrSrc = m[3] ?? "";
    const selfClosing = m[4] === "/";

    if (closing) {
      const top = stack.pop();
      if (!top || top.name !== qname) return false;
      if (inStyle && qname.split(":").pop() === "style") {
        if (!cssIsSafe(styleText)) return false;
        inStyle = false;
        styleText = "";
      }
      scope = top.scope;
      continue;
    }

    // Attributes (quoted only), with namespace declarations first.
    const attrs: Array<[string, string]> = [];
    const attrRe = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let consumed = "";
    for (let a = attrRe.exec(attrSrc); a; a = attrRe.exec(attrSrc)) {
      attrs.push([a[1]!, decodeEntities(a[2] ?? a[3] ?? "")]);
      consumed += a[0];
    }
    if (attrSrc.replace(/\s+/g, "") !== consumed.replace(/\s+/g, "")) return false; // unquoted / malformed attribute

    const childScope: Scope = { ...scope };
    for (const [name, value] of attrs) {
      if (name === "xmlns") childScope[""] = value;
      else if (name.startsWith("xmlns:")) childScope[name.slice(6)] = value;
    }

    const colon = qname.indexOf(":");
    const prefix = colon === -1 ? "" : qname.slice(0, colon);
    const local = colon === -1 ? qname : qname.slice(colon + 1);
    // A document without any xmlns at all is treated as SVG (unprefixed only).
    const ns = prefix === "" ? (childScope[""] ?? SVG_NS) : childScope[prefix];
    if (ns !== SVG_NS) return false;
    if (!ALLOWED_ELEMENTS.has(local)) return false;
    if (!seenRoot) {
      if (local !== "svg") return false;
      seenRoot = true;
    } else if (stack.length === 0) {
      return false; // a second root
    }

    for (const [name, value] of attrs) {
      if (name.startsWith("xmlns")) {
        if (name === "xmlns" || name.startsWith("xmlns:")) {
          // Only the SVG and XLink namespaces may be declared.
          if (value !== SVG_NS && value !== XLINK_NS) return false;
          continue;
        }
        return false;
      }
      const isData = /^(data|aria)-[a-z0-9-]+$/.test(name);
      if (!isData && !ALLOWED_ATTRIBUTES.has(name)) {
        // `x:href` where x is bound to the XLink namespace is the same attribute as xlink:href.
        const c = name.indexOf(":");
        const aLocal = c === -1 ? name : name.slice(c + 1);
        if (!(c !== -1 && aLocal === "href" && childScope[name.slice(0, c)] === XLINK_NS)) return false;
      }
      if (name === "style" && !cssIsSafe(value)) return false;
      if (name.endsWith("href") && !value.trim().startsWith("#")) return false;
      if (/^on/i.test(name)) return false;
      if (!cssIsSafe(value)) return false;
    }

    if (!selfClosing) {
      stack.push({ name: qname, scope });
      scope = childScope;
      if (local === "style") inStyle = true;
    }
  }

  if (stack.length !== 0 || !seenRoot) return false;
  for (const t of cdataTexts) if (!cssIsSafe(t)) return false;
  if (/</.test(body.slice(last))) return false;
  return true;
}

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
  if (!structureIsSafe(body)) return null;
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
