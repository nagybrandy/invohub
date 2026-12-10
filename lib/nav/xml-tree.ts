// lib/nav/xml-tree.ts
// Minimal, dependency-free XML tree parser for the structural checks in
// xsd-validate.ts and the read-back summary in readback.ts. It is NOT a
// general XML parser: no DTDs, no entity expansion beyond the five
// predefined ones. It does enforce well-formedness (balanced, correctly
// nested tags, one root) and resolves default/prefixed namespaces.

export type XmlNode = {
  /** Local name (prefix stripped). */
  name: string;
  /** Resolved namespace URI, or "" when none. */
  ns: string;
  children: XmlNode[];
  /** Concatenated direct text, trimmed. */
  text: string;
};

export class XmlParseError extends Error {}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let rest = raw;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) {
    attrs[match[1]] = match[3] ?? match[4] ?? "";
    rest = rest.replace(match[0], "");
  }
  if (rest.trim().replace(/\/$/, "").trim() !== "") {
    throw new XmlParseError(`Hibás attribútum: "${raw.trim().slice(0, 60)}"`);
  }
  return attrs;
}

type Frame = { node: XmlNode; qname: string; scope: Record<string, string> };

/** Parses `xml` into a tree; throws XmlParseError when it is not well-formed. */
export function parseXmlTree(xml: string): XmlNode {
  const src = xml.replace(/^﻿/, "");
  const stack: Frame[] = [];
  let root: XmlNode | null = null;
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const textEnd = lt === -1 ? src.length : lt;
    const text = src.slice(i, textEnd);
    if (text.trim() !== "") {
      const top = stack[stack.length - 1];
      if (!top) throw new XmlParseError("Szöveg a gyökérelemen kívül.");
      top.node.text += decodeEntities(text);
    }
    if (lt === -1) break;

    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end === -1) throw new XmlParseError("Lezáratlan megjegyzés.");
      i = end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      const top = stack[stack.length - 1];
      if (end === -1 || !top) throw new XmlParseError("Hibás CDATA blokk.");
      top.node.text += src.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      if (end === -1) throw new XmlParseError("Lezáratlan feldolgozási utasítás.");
      i = end + 2;
      continue;
    }
    if (src.startsWith("<!", lt)) throw new XmlParseError("DTD / deklaráció nem engedélyezett.");

    const gt = src.indexOf(">", lt);
    if (gt === -1) throw new XmlParseError("Lezáratlan címke.");
    const inner = src.slice(lt + 1, gt);
    i = gt + 1;

    if (inner.startsWith("/")) {
      const qname = inner.slice(1).trim();
      const top = stack.pop();
      if (!top || top.qname !== qname) {
        throw new XmlParseError(`Záró címke </${qname}> nem egyezik a nyitóval${top ? ` <${top.qname}>` : ""}.`);
      }
      continue;
    }

    const selfClosing = inner.endsWith("/");
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const nameMatch = body.match(/^([A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?)([\s\S]*)$/);
    if (!nameMatch) throw new XmlParseError(`Hibás elemnév: "<${inner.slice(0, 40)}".`);
    const qname = nameMatch[1];
    const attrs = parseAttributes(nameMatch[2]);

    const parentScope = stack[stack.length - 1]?.scope ?? {};
    const scope = { ...parentScope };
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "xmlns") scope[""] = value;
      else if (key.startsWith("xmlns:")) scope[key.slice(6)] = value;
    }
    const colon = qname.indexOf(":");
    const prefix = colon === -1 ? "" : qname.slice(0, colon);
    const node: XmlNode = {
      name: colon === -1 ? qname : qname.slice(colon + 1),
      ns: scope[prefix] ?? "",
      children: [],
      text: "",
    };

    const parent = stack[stack.length - 1];
    if (parent) parent.node.children.push(node);
    else if (root) throw new XmlParseError("Több gyökérelem.");
    else root = node;

    if (!selfClosing) stack.push({ node, qname, scope });
  }

  if (stack.length > 0) throw new XmlParseError(`Lezáratlan elem: <${stack[stack.length - 1].qname}>.`);
  if (!root) throw new XmlParseError("Nincs gyökérelem.");
  const finalize = (n: XmlNode) => {
    n.text = n.text.trim();
    n.children.forEach(finalize);
  };
  finalize(root);
  return root;
}

export function childOf(node: XmlNode | undefined | null, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name);
}

export function childrenOf(node: XmlNode | undefined | null, name: string): XmlNode[] {
  return node?.children.filter((c) => c.name === name) ?? [];
}

/** Walks a path of child names, e.g. pathOf(root, "invoiceMain", "invoice"). */
export function pathOf(node: XmlNode | undefined | null, ...names: string[]): XmlNode | undefined {
  let cur: XmlNode | undefined | null = node;
  for (const name of names) cur = childOf(cur, name);
  return cur ?? undefined;
}
