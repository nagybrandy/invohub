import { parseRichText } from "@/lib/assistant/rich-text";

describe("parseRichText", () => {
  it("plain text is one paragraph", () => {
    expect(parseRichText("Szia!")).toEqual([{ type: "paragraph", lines: [[{ text: "Szia!", bold: false }]] }]);
  });

  it("blank lines split paragraphs; single newlines stay lines of one paragraph", () => {
    const out = parseRichText("első\nmásodik\n\nharmadik");
    expect(out).toEqual([
      { type: "paragraph", lines: [[{ text: "első", bold: false }], [{ text: "második", bold: false }]] },
      { type: "paragraph", lines: [[{ text: "harmadik", bold: false }]] },
    ]);
  });

  it("**bold** inline, also several in one line", () => {
    expect(parseRichText("Kintlévőség: **120 000 Ft**, ebből **lejárt** 40 000 Ft")[0]).toEqual({
      type: "paragraph",
      lines: [
        [
          { text: "Kintlévőség: ", bold: false },
          { text: "120 000 Ft", bold: true },
          { text: ", ebből ", bold: false },
          { text: "lejárt", bold: true },
          { text: " 40 000 Ft", bold: false },
        ],
      ],
    });
  });

  it("an unclosed ** stays literal", () => {
    expect(parseRichText("2 ** 3")[0]).toEqual({ type: "paragraph", lines: [[{ text: "2 ** 3", bold: false }]] });
  });

  it("'- ' and '* ' bullets, one level", () => {
    expect(parseRichText("Lista:\n- egy\n* **kettő**\n  - három")).toEqual([
      { type: "paragraph", lines: [[{ text: "Lista:", bold: false }]] },
      {
        type: "bullets",
        items: [[{ text: "egy", bold: false }], [{ text: "kettő", bold: true }], [{ text: "három", bold: false }]],
      },
    ]);
  });

  it("'1.' numbered lists keep their starting number", () => {
    expect(parseRichText("3. c\n4. d")).toEqual([
      { type: "numbered", start: 3, items: [[{ text: "c", bold: false }], [{ text: "d", bold: false }]] },
    ]);
  });

  it("links, images, HTML, headings, code and tables stay literal text", () => {
    const raw = "# Cím\n[kattints](https://evil.example) ![img](x.png) <b>hi</b> `code` https://x.hu\n| a | b |";
    const text = parseRichText(raw)
      .flatMap((b) => (b.type === "paragraph" ? b.lines.flat() : b.items.flat()))
      .map((s) => s.text)
      .join("\n");
    expect(text).toBe(raw);
  });

  it("empty input gives no blocks", () => {
    expect(parseRichText("")).toEqual([]);
    expect(parseRichText("\n\n  \n")).toEqual([]);
  });
});
