// lib/invoices/paper/display-list.test.ts
// The tap against a real pdfkit document, one primitive at a time. The
// renderer-wide guarantees (byte identity, oracle agreement, no unsupported
// call, region marks) live in display-list.parity.test.ts.
/** @jest-environment node */
import { createDisplayListTap, type GroupOp, type LeafOp } from "@/lib/invoices/paper/display-list";
import { createPdfDocument, withPdfKitFonts } from "@/lib/invoices/pdf-document";

type Doc = ReturnType<typeof createPdfDocument>;

function draw(run: (doc: Doc) => void, size = 595.28) {
  const tap = createDisplayListTap();
  withPdfKitFonts(() => {
    const doc = createPdfDocument({ size: [size, 841.89], bufferPages: true, margins: { top: 0, left: 0, right: 0, bottom: 0 } });
    tap.attach(doc);
    doc.on("data", () => {});
    run(doc);
    doc.flushPages();
    doc.end();
  });
  return tap.finish();
}

const leaves = (ops: Array<LeafOp | GroupOp>): LeafOp[] => ops.flatMap((op) => (op.kind === "group" ? op.ops : [op]));

describe("createDisplayListTap", () => {
  it("records a text line with font, size, colour, spacing and the pdfkit baseline", () => {
    const list = draw((doc) => {
      doc.font("Helvetica-Bold").fontSize(20).fillColor("#112233");
      doc.text("Hello", 50, 100, { characterSpacing: 2, lineBreak: false });
    });
    const [op] = list.pages[0]!;
    expect(op).toMatchObject({ kind: "text", text: "Hello", font: "Helvetica-Bold", size: 20, color: "#112233", spacing: 2, opacity: 1, x: 50 });
    // Helvetica-Bold ascender is 718/1000 of the size
    expect((op as { baseline: number }).baseline).toBeCloseTo(100 + 0.718 * 20, 3);
    expect((op as { width: number }).width).toBeGreaterThan(0);
    expect(list.fonts).toEqual(["Helvetica-Bold"]);
  });

  it("computes x for left, right and centre alignment the way pdfkit does", () => {
    const list = draw((doc) => {
      doc.font("Helvetica").fontSize(10).fillColor("#000000");
      doc.text("Left", 100, 10, { width: 200, align: "left" });
      doc.text("Right", 100, 30, { width: 200, align: "right" });
      doc.text("Centre", 100, 50, { width: 200, align: "center" });
    });
    const texts = list.pages[0]!.filter((op) => op.kind === "text") as Array<{ x: number; width: number; text: string }>;
    const byText = Object.fromEntries(texts.map((t) => [t.text, t]));
    expect(byText.Left!.x).toBeCloseTo(100, 3);
    expect(byText.Right!.x + byText.Right!.width).toBeCloseTo(300, 2);
    expect(byText.Centre!.x + byText.Centre!.width / 2).toBeCloseTo(200, 2);
  });

  it("emits one op per wrapped line", () => {
    const list = draw((doc) => {
      doc.font("Helvetica").fontSize(12).fillColor("#000000");
      doc.text("alpha beta gamma delta epsilon zeta eta theta", 10, 10, { width: 60 });
    });
    const lines = list.pages[0]!.filter((op) => op.kind === "text");
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.map((l) => (l as { text: string }).text).join(" ")).toBe("alpha beta gamma delta epsilon zeta eta theta");
  });

  it("records rect, roundedRect, line and paint with the colour current at fill / stroke time", () => {
    const list = draw((doc) => {
      doc.rect(10, 20, 30, 40).fill("#ff0000");
      doc.save();
      doc.lineWidth(2).strokeColor("#00ff00");
      doc.roundedRect(5, 6, 70, 80, 4).stroke();
      doc.restore();
      doc.moveTo(0, 10).lineTo(100, 10).strokeColor("#0000ff").lineWidth(0.5).stroke();
    });
    const [rect, rounded, line] = list.pages[0]!;
    expect(rect).toMatchObject({ kind: "rect", x: 10, y: 20, w: 30, h: 40, r: 0, fill: "#ff0000" });
    expect(rounded).toMatchObject({ kind: "rect", x: 5, y: 6, w: 70, h: 80, r: 4, stroke: "#00ff00", lineWidth: 2 });
    expect(line).toEqual({ kind: "line", x1: 0, y1: 10, x2: 100, y2: 10, color: "#0000ff", lineWidth: 0.5 });
  });

  it("restore() brings back the saved graphics state", () => {
    const list = draw((doc) => {
      doc.lineWidth(3);
      doc.save();
      doc.lineWidth(9);
      doc.restore();
      doc.rect(0, 0, 5, 5).stroke();
    });
    expect(list.pages[0]![0]).toMatchObject({ kind: "rect", lineWidth: 3 });
  });

  it("a rotation becomes a group with the same CTM, carrying the fill opacity (the watermark)", () => {
    const list = draw((doc) => {
      doc.font("Helvetica").fontSize(40);
      doc.save();
      doc.rotate(-24, { origin: [200, 300] });
      doc.fillColor("#E8590C").fillOpacity(0.07);
      doc.text("PISZKOZAT", 100, 280, { lineBreak: false });
      doc.restore();
      doc.fillColor("#000000").text("after", 10, 10, { lineBreak: false });
    });
    const [group, after] = list.pages[0]!;
    expect(group!.kind).toBe("group");
    const g = group as GroupOp;
    const rad = (-24 * Math.PI) / 180;
    expect(g.transform[0]).toBeCloseTo(Math.cos(rad), 9);
    expect(g.transform[1]).toBeCloseTo(Math.sin(rad), 9);
    expect(g.ops[0]).toMatchObject({ kind: "text", text: "PISZKOZAT", opacity: 0.07, color: "#E8590C" });
    expect(after).toMatchObject({ kind: "text", text: "after", opacity: 1 });
  });

  it("translate + scale + path + circle (the brand mark) become a group of path / circle ops", () => {
    const list = draw((doc) => {
      doc.save();
      doc.translate(100, 50);
      doc.scale(0.5);
      doc.path("M 0 0 L 10 10").lineWidth(2).lineCap("round").lineJoin("round").strokeColor("#111111").stroke();
      doc.circle(5, 5, 3).fillColor("#222222").fill();
      doc.restore();
    });
    const [group] = list.pages[0]!;
    const g = group as GroupOp;
    expect(g.transform).toEqual([0.5, 0, 0, 0.5, 100, 50]);
    expect(g.ops[0]).toMatchObject({ kind: "path", d: "M 0 0 L 10 10", stroke: "#111111", lineWidth: 2, cap: "round", join: "round" });
    expect(g.ops[1]).toMatchObject({ kind: "circle", cx: 5, cy: 5, r: 3, fill: "#222222" });
  });

  it("a polyline of more than two points is a path op", () => {
    const list = draw((doc) => {
      doc.moveTo(0, 0).lineTo(10, 0).lineTo(10, 10).stroke();
    });
    expect(list.pages[0]![0]).toMatchObject({ kind: "path", d: "M 0 0 L 10 0 L 10 10" });
  });

  it("an image is recorded with the rectangle pdfkit places (width/height and fit + align)", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const list = draw((doc) => {
      doc.image(png, 10, 20, { width: 30, height: 30 });
      doc.image(png, 100, 200, { fit: [40, 20], align: "center", valign: "center" });
    });
    const [a, b] = list.pages[0]! as Array<{ kind: string; x: number; y: number; w: number; h: number }>;
    expect(a).toMatchObject({ kind: "image", x: 10, y: 20, w: 30, h: 30 });
    // a 1x1 image fitted into 40x20 is a 20x20 square, centred
    expect(b).toMatchObject({ kind: "image", x: 110, y: 200, w: 20, h: 20 });
    expect(list.logo?.dataUri.startsWith("data:image/png;base64,")).toBe(true);
    expect(list.logo?.hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("addPage starts a new page; switchToPage routes later drawing (footers) to that page", () => {
    const list = draw((doc) => {
      doc.font("Helvetica").fontSize(10).fillColor("#000000");
      doc.text("page one", 10, 10, { lineBreak: false });
      doc.addPage();
      doc.text("page two", 10, 10, { lineBreak: false });
      doc.switchToPage(0);
      doc.text("footer 1/2", 10, 800, { lineBreak: false });
      doc.switchToPage(1);
      doc.text("footer 2/2", 10, 800, { lineBreak: false });
    });
    const text = (page: number) => list.pages[page]!.map((op) => (op as { text: string }).text);
    expect(list.pages).toHaveLength(2);
    expect(text(0)).toEqual(["page one", "footer 1/2"]);
    expect(text(1)).toEqual(["page two", "footer 2/2"]);
  });

  it("a page added by text() overflow is a new page too", () => {
    const list = draw((doc) => {
      doc.font("Helvetica").fontSize(12).fillColor("#000000");
      doc.page.margins.bottom = 800;
      doc.text("one two three four five six seven eight nine ten ".repeat(40), 10, 10, { width: 100 });
    });
    expect(list.pages.length).toBeGreaterThan(1);
    expect(leaves(list.pages[1]!).length).toBeGreaterThan(0);
  });

  it("an observation that throws is recorded as unsupported and the real call still runs", () => {
    const tap = createDisplayListTap();
    let drawn = false;
    withPdfKitFonts(() => {
      const doc = createPdfDocument({ size: "A4", bufferPages: true });
      doc.on("data", () => {});
      const real = doc.widthOfString.bind(doc);
      let first = true;
      doc.widthOfString = ((...args: Parameters<typeof real>) => {
        if (first) {
          first = false;
          throw new Error("boom");
        }
        return real(...args);
      }) as typeof doc.widthOfString;
      tap.attach(doc);
      const original = doc.rect.bind(doc);
      doc.rect = ((...a: Parameters<typeof original>) => {
        drawn = true;
        return original(...a);
      }) as typeof doc.rect;
      doc.font("Helvetica").text("x", 0, 0, { lineBreak: false });
      doc.rect(0, 0, 1, 1).fill("#000000");
      doc.end();
    });
    expect(tap.unsupported).toContain("_fragment");
    expect(drawn).toBe(true);
  });

  it("marks regions on the page being drawn, or an explicit page", () => {
    const tap = createDisplayListTap();
    withPdfKitFonts(() => {
      const doc = createPdfDocument({ size: "A4", bufferPages: true });
      tap.attach(doc);
      doc.on("data", () => {});
      tap.mark("buyer", { x: 1, y: 2, w: 3, h: 4 });
      doc.addPage();
      tap.mark("line:a", { x: 5, y: 6, w: 7, h: 8 });
      tap.mark("notes", { x: 9, y: 9, w: 9, h: 9 }, 0);
      doc.end();
    });
    expect(tap.finish().regions).toEqual([
      { id: "buyer", page: 0, x: 1, y: 2, w: 3, h: 4 },
      { id: "line:a", page: 1, x: 5, y: 6, w: 7, h: 8 },
      { id: "notes", page: 0, x: 9, y: 9, w: 9, h: 9 },
    ]);
  });

  describe("unsupported primitives are recorded, never silently dropped", () => {
    it.each([
      ["ellipse", (doc: Doc) => doc.ellipse(10, 10, 5, 3).fill("#000000")],
      ["polygon", (doc: Doc) => doc.polygon([0, 0], [10, 0], [5, 10]).fill("#000000")],
      ["bezierCurveTo", (doc: Doc) => doc.moveTo(0, 0).bezierCurveTo(1, 1, 2, 2, 3, 3).stroke()],
      ["dash", (doc: Doc) => doc.dash(2).moveTo(0, 0).lineTo(5, 5).stroke()],
      ["clip", (doc: Doc) => doc.rect(0, 0, 5, 5).clip()],
      ["opacity", (doc: Doc) => doc.opacity(0.5)],
      ["transform", (doc: Doc) => doc.transform(1, 0, 0, 1, 5, 5)],
      ["text(underline)", (doc: Doc) => doc.font("Helvetica").text("u", 0, 0, { underline: true })],
      ["fill(non-string)", (doc: Doc) => doc.rect(0, 0, 5, 5).fill([1, 2, 3, 4] as never)],
    ])("%s", (name, run) => {
      const list = draw((doc) => run(doc));
      expect(list.unsupported).toContain(name);
    });

    it("pdfkit's own nested calls (roundedRect curves, text transforms) are not reported", () => {
      const list = draw((doc) => {
        doc.font("Helvetica").fontSize(9).fillColor("#000000");
        doc.roundedRect(0, 0, 20, 20, 4).fill("#cccccc");
        doc.text("x", 5, 5, { lineBreak: false });
      });
      expect(list.unsupported).toEqual([]);
    });
  });
});
