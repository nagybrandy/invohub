// lib/bank-import/xml.ts
// Minimal dependency-free XML reader, sufficient for ISO 20022 statements.
// Namespace prefixes are stripped from element names. No DTD/entity expansion
// beyond the five predefined and numeric entities (no XXE surface).

export type XmlNode = {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    return ENTITIES[e] ?? m;
  });
}

function localName(name: string): string {
  const i = name.indexOf(":");
  return i >= 0 ? name.slice(i + 1) : name;
}

/** Linear-time attribute scanner (no regex backtracking on hostile input). */
function parseAttrs(src: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const isWs = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r";
  const n = src.length;
  let i = 0;
  while (i < n) {
    while (i < n && isWs(src[i])) i++;
    const start = i;
    while (i < n && !isWs(src[i]) && src[i] !== "=") i++;
    const name = src.slice(start, i);
    while (i < n && isWs(src[i])) i++;
    if (src[i] !== "=") continue; // valueless token: ignore
    i++;
    while (i < n && isWs(src[i])) i++;
    const q = src[i];
    if (q !== '"' && q !== "'") continue;
    const end = src.indexOf(q, i + 1);
    if (end < 0) break;
    if (name) attrs[name] = decodeEntities(src.slice(i + 1, end));
    i = end + 1;
  }
  return attrs;
}

export const MAX_XML_BYTES = 10 * 1024 * 1024;

/** Parses a document and returns its root element. Throws on malformed input. */
export function parseXml(input: string): XmlNode {
  if (input.length > MAX_XML_BYTES) throw new Error("XML input too large");
  const src = input.replace(/^﻿/, "");
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt < 0) {
      top.text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top.text += decodeEntities(src.slice(i, lt));

    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end < 0) throw new Error("XML: unterminated comment");
      i = end + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      if (end < 0) throw new Error("XML: unterminated CDATA");
      top.text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      if (end < 0) throw new Error("XML: unterminated processing instruction");
      i = end + 2;
    } else if (src.startsWith("<!", lt)) {
      // DOCTYPE: skipped, never expanded.
      const end = src.indexOf(">", lt + 2);
      if (end < 0) throw new Error("XML: unterminated declaration");
      i = end + 1;
    } else if (src.startsWith("</", lt)) {
      const end = src.indexOf(">", lt + 2);
      if (end < 0) throw new Error("XML: unterminated closing tag");
      const name = localName(src.slice(lt + 2, end).trim());
      const closed = stack.pop();
      if (!closed || stack.length === 0 || closed.name !== name) {
        throw new Error(`XML: mismatched closing tag </${name}>`);
      }
      i = end + 1;
    } else {
      // Find the end of the start tag, honouring quoted attribute values.
      let j = lt + 1;
      let quote: string | null = null;
      for (; j < src.length; j++) {
        const c = src[j];
        if (quote) {
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") quote = c;
        else if (c === ">") break;
      }
      if (j >= src.length) throw new Error("XML: unterminated start tag");
      let inner = src.slice(lt + 1, j);
      const selfClosing = inner.endsWith("/");
      if (selfClosing) inner = inner.slice(0, -1);
      const m = /^([^\s/>]+)([\s\S]*)$/.exec(inner.trim());
      if (!m) throw new Error("XML: empty tag");
      const node: XmlNode = {
        name: localName(m[1]),
        attrs: parseAttrs(m[2]),
        children: [],
        text: "",
      };
      // Keep xmlns on the node so callers can detect the schema version.
      top.children.push(node);
      if (!selfClosing) stack.push(node);
      i = j + 1;
    }
  }

  if (stack.length !== 1) throw new Error("XML: unclosed element");
  if (root.children.length !== 1) throw new Error("XML: expected exactly one root element");
  return root.children[0];
}

export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name);
}

export function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((c) => c.name === name) ?? [];
}

/** Follows a path of direct child names. */
export function path(node: XmlNode | undefined, ...names: string[]): XmlNode | undefined {
  let cur = node;
  for (const n of names) cur = child(cur, n);
  return cur;
}

/** First descendant (depth-first) with the given name. */
export function descendant(node: XmlNode | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  for (const c of node.children) {
    if (c.name === name) return c;
    const hit = descendant(c, name);
    if (hit) return hit;
  }
  return undefined;
}

export function textOf(node: XmlNode | undefined): string | null {
  const t = node?.text.trim();
  return t ? t : null;
}
