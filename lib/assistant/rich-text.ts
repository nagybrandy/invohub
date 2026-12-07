// lib/assistant/rich-text.ts
// The formatting subset of assistant bubbles (spec §3.1): paragraphs, one level
// of "- " / "* " bullets and "1." numbered lists, and **bold** inline. Our own
// line-based parser, so nothing else can sneak in: links, bare URLs, images,
// HTML, headings, code and tables stay literal text. The output is plain data
// rendered as Text nodes; no HTML, no Linking.

export type Span = { text: string; bold: boolean };
/** One visual line of spans. */
export type RichLine = Span[];

export type Block =
  | { type: "paragraph"; lines: RichLine[] }
  | { type: "bullets"; items: RichLine[] }
  | { type: "numbered"; start: number; items: RichLine[] };

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const BOLD = /\*\*(?=\S)([\s\S]*?\S)\*\*/g;

/** `**bold**` spans; an unmatched `**` stays literal. */
export function parseInline(line: string): RichLine {
  const spans: Span[] = [];
  let last = 0;
  for (const m of line.matchAll(BOLD)) {
    const at = m.index ?? 0;
    if (at > last) spans.push({ text: line.slice(last, at), bold: false });
    spans.push({ text: m[1], bold: true });
    last = at + m[0].length;
  }
  if (last < line.length) spans.push({ text: line.slice(last), bold: false });
  return spans.length ? spans : [{ text: line, bold: false }];
}

/** Longer answers are cut before parsing (the model's replies are far shorter; this bounds the work). */
export const MAX_RICH_TEXT_CHARS = 20_000;

export function parseRichText(input: string): Block[] {
  const text = input.length > MAX_RICH_TEXT_CHARS ? input.slice(0, MAX_RICH_TEXT_CHARS) : input;
  const blocks: Block[] = [];
  let current: Block | null = null;
  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (const [index, raw] of lines.entries()) {
    if (raw.trim() === "") {
      flush();
      continue;
    }
    const bullet = BULLET.exec(raw);
    let numbered = bullet ? null : NUMBERED.exec(raw);
    // A lone "15. napon belül" or "3. negyedév" is a Hungarian ordinal, not a list: a numbered
    // list starts at 1 or runs over at least two lines.
    if (numbered && current?.type !== "numbered" && numbered[1] !== "1" && !NUMBERED.test(lines[index + 1] ?? "")) numbered = null;
    if (bullet) {
      if (current?.type !== "bullets") {
        flush();
        current = { type: "bullets", items: [] };
      }
      (current as Extract<Block, { type: "bullets" }>).items.push(parseInline(bullet[1]));
    } else if (numbered) {
      if (current?.type !== "numbered") {
        flush();
        current = { type: "numbered", start: Number(numbered[1]), items: [] };
      }
      (current as Extract<Block, { type: "numbered" }>).items.push(parseInline(numbered[2]));
    } else {
      if (current?.type !== "paragraph") {
        flush();
        current = { type: "paragraph", lines: [] };
      }
      (current as Extract<Block, { type: "paragraph" }>).lines.push(parseInline(raw));
    }
  }
  flush();
  return blocks;
}
