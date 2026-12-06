// lib/invoices/paper/display-list.ts
// A read-only tap on a pdfkit document: it OBSERVES what the real invoice
// renderers (render-paper.ts, pdf-legacy.ts) draw and turns it into a plain,
// JSON-serialisable display list that a client can replay (react-native-svg)
// so the composer shows exactly the invoice that will be issued.
// Plan: docs/plans/2026-12-05-composer-real-invoice-view.md.
//
// Hard rule: the tap never alters a call, an argument or a return value, so
// the PDF bytes are identical with and without it (display-list.parity.test).
// It reads pdfkit internals (`_fragment`, `_font`, `_fontSize`), hence the
// exact pdfkit version pin in package.json.
//
// Anything drawn that the tap cannot express is recorded in `unsupported`;
// the parity test requires that to be empty for every fixture, so a renderer
// change that introduces a new primitive fails until it is supported here and
// in PaperCanvas.
import { createHash } from "node:crypto";
import type PDFDocument from "pdfkit";

type Doc = InstanceType<typeof PDFDocument>;

/** CTM as pdfkit/SVG: matrix(a b c d e f). */
export type Matrix = [number, number, number, number, number, number];

export type TextOp = {
  kind: "text";
  /** Left edge of the ink, pt (alignment already applied). */
  x: number;
  baseline: number;
  text: string;
  /** The name the font was registered under in pdfkit. */
  font: string;
  size: number;
  color: string;
  opacity: number;
  /** characterSpacing, pt. */
  spacing: number;
  /** Ink width of the line, pt (the client forces it with textLength). */
  width: number;
};
export type RectOp = {
  kind: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  /** Corner radius, pt. */
  r: number;
  fill?: string;
  stroke?: string;
  lineWidth: number;
  opacity: number;
};
export type LineOp = {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  lineWidth: number;
};
export type PathOp = {
  kind: "path";
  /** SVG path data. */
  d: string;
  fill?: string;
  stroke?: string;
  lineWidth: number;
  cap: "butt" | "round" | "square";
  join: "miter" | "round" | "bevel";
  opacity: number;
};
export type CircleOp = {
  kind: "circle";
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  stroke?: string;
  lineWidth: number;
  cap: "butt" | "round" | "square";
  join: "miter" | "round" | "bevel";
  opacity: number;
};
export type ImageOp = { kind: "image"; x: number; y: number; w: number; h: number; key: "logo" };
/** Ops drawn under a non-identity CTM (the draft watermark, the brand mark). */
export type GroupOp = { kind: "group"; transform: Matrix; ops: LeafOp[] };

export type LeafOp = TextOp | RectOp | LineOp | PathOp | CircleOp | ImageOp;
export type Op = LeafOp | GroupOp;

export type Region = { id: string; page: number; x: number; y: number; w: number; h: number };
export type Bounds = { x: number; y: number; w: number; h: number };
/** Region hook; `page` defaults to the page being drawn. */
export type MarkFn = (id: string, bounds: Bounds, page?: number) => void;

export type DisplayList = {
  v: 1;
  pageSize: { w: number; h: number };
  pages: Op[][];
  regions: Region[];
  /** Distinct font names used by text ops, in first-use order. */
  fonts: string[];
  logo?: { hash: string; dataUri: string };
};

export type DisplayListTap = {
  /** Wraps the document's instance methods. Call once, right after creating it. */
  attach(doc: Doc): void;
  /** Records a region at the current page. */
  mark: MarkFn;
  /** Calls the tap saw but cannot express (must be empty in the parity test). */
  readonly unsupported: string[];
  finish(): DisplayList & { unsupported: string[] };
};

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

type GState = {
  fill: string;
  stroke: string;
  lineWidth: number;
  cap: PathOp["cap"];
  join: PathOp["join"];
  opacity: number;
  ctm: Matrix;
};

type Pending =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r: number }
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "path"; d: string };

const CAPS: Record<string, PathOp["cap"]> = { butt: "butt", round: "round", square: "square", "0": "butt", "1": "round", "2": "square" };
const JOINS: Record<string, PathOp["join"]> = { miter: "miter", round: "round", bevel: "bevel", "0": "miter", "1": "round", "2": "bevel" };

/** Same composition as pdfkit's `transform`. */
function multiply(m: Matrix, [a, b, c, d, e, f]: Matrix): Matrix {
  return [
    m[0] * a + m[2] * b,
    m[1] * a + m[3] * b,
    m[0] * c + m[2] * d,
    m[1] * c + m[3] * d,
    m[0] * e + m[2] * f + m[4],
    m[1] * e + m[3] * f + m[5],
  ];
}

const isIdentity = (m: Matrix) => m.every((v, i) => Math.abs(v - IDENTITY[i]!) < 1e-12);
const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** Magic-byte sniff of the logo image the renderer embedded. */
function imageDataUri(buffer: Buffer): string | null {
  const mime =
    buffer[0] === 0x89 && buffer[1] === 0x50
      ? "image/png"
      : buffer[0] === 0xff && buffer[1] === 0xd8
        ? "image/jpeg"
        : null;
  return mime ? `data:${mime};base64,${buffer.toString("base64")}` : null;
}

export function createDisplayListTap(): DisplayListTap {
  const pages: Op[][] = [[]];
  const regions: Region[] = [];
  const unsupported: string[] = [];
  const fonts: string[] = [];
  let logoBuffer: Buffer | null = null;
  let pageSize = { w: 595.28, h: 841.89 };

  let current = 0;
  let fontName = "";
  let state: GState = {
    fill: "#000000",
    stroke: "#000000",
    lineWidth: 1,
    cap: "butt",
    join: "miter",
    opacity: 1,
    ctm: IDENTITY,
  };
  const stack: GState[] = [];
  let pending: Pending | null = null;
  // Open subpath of moveTo/lineTo calls, as SVG path segments.
  let segments: string[] = [];
  let segmentPoints = 0;
  // Calls made BY pdfkit inside a wrapped call (roundedRect -> bezier, text ->
  // transform, ...) are not drawing decisions of the renderer.
  let depth = 0;

  const unsupp = (name: string) => {
    if (!unsupported.includes(name)) unsupported.push(name);
  };

  const emit = (op: LeafOp) => {
    const list = pages[current] ?? (pages[current] = []);
    if (isIdentity(state.ctm)) {
      list.push(op);
      return;
    }
    const last = list[list.length - 1];
    if (last && last.kind === "group" && last.transform.every((v, i) => v === state.ctm[i])) {
      last.ops.push(op);
    } else {
      list.push({ kind: "group", transform: [...state.ctm] as Matrix, ops: [op] });
    }
  };

  const paint = (kind: "fill" | "stroke", colorArg: unknown) => {
    const color = typeof colorArg === "string" ? colorArg : undefined;
    if (colorArg != null && color === undefined) unsupp(`${kind}(non-string)`);
    if (kind === "fill" && color) state.fill = color;
    if (kind === "stroke" && color) state.stroke = color;
    const shape: Pending | null =
      pending ??
      (segments.length > 0 ? { kind: "path", d: segments.join(" ") } : null);
    const isFill = kind === "fill";
    const paintColor = isFill ? state.fill : state.stroke;
    const paintProps = isFill ? { fill: paintColor } : { stroke: paintColor };
    if (shape) {
      if (shape.kind === "rect") {
        emit({
          kind: "rect",
          x: shape.x,
          y: shape.y,
          w: shape.w,
          h: shape.h,
          r: shape.r,
          ...paintProps,
          lineWidth: state.lineWidth,
          opacity: isFill ? state.opacity : 1,
        });
      } else if (shape.kind === "circle") {
        emit({
          kind: "circle",
          cx: shape.cx,
          cy: shape.cy,
          r: shape.r,
          ...paintProps,
          lineWidth: state.lineWidth,
          cap: state.cap,
          join: state.join,
          opacity: isFill ? state.opacity : 1,
        });
      } else if (!isFill && segmentPoints === 2 && /^M [^A-Za-z]+ L [^A-Za-z]+$/.test(shape.d)) {
        const [m, l] = shape.d.split(" L ");
        const [x1, y1] = m!.slice(2).split(" ").map(Number);
        const [x2, y2] = l!.split(" ").map(Number);
        emit({ kind: "line", x1: x1!, y1: y1!, x2: x2!, y2: y2!, color: state.stroke, lineWidth: state.lineWidth });
      } else {
        emit({
          kind: "path",
          d: shape.d,
          ...paintProps,
          lineWidth: state.lineWidth,
          cap: state.cap,
          join: state.join,
          opacity: isFill ? state.opacity : 1,
        });
      }
    }
    pending = null;
    segments = [];
    segmentPoints = 0;
  };

  const attach = (doc: Doc) => {
    const d = doc as unknown as Record<string, (...args: unknown[]) => unknown> & {
      _font?: { ascender: number };
      _fontSize: number;
      page: { width: number; height: number };
    };
    pageSize = { w: d.page.width, h: d.page.height };

    /** Replaces d[name] with a wrapper that calls `observe` (top level only), then the original. */
    const wrap = (name: string, observe: (args: unknown[], original: (...a: unknown[]) => unknown) => void) => {
      const original = d[name];
      if (typeof original !== "function") return;
      d[name] = function wrapped(...args: unknown[]) {
        const topLevel = depth === 0;
        if (topLevel) {
          // The tap must never break a render: a failed observation is recorded as unsupported.
          try {
            observe(args, original);
          } catch {
            unsupp(name);
          }
        }
        depth += 1;
        try {
          return original.apply(doc, args);
        } finally {
          depth -= 1;
        }
      };
    };
    const flag = (name: string) => wrap(name, () => unsupp(name));

    // --- state
    wrap("font", (args) => {
      if (typeof args[0] === "string") fontName = args[0];
      else unsupp("font(non-string)");
    });
    wrap("save", () => {
      stack.push({ ...state });
    });
    wrap("restore", () => {
      const top = stack.pop();
      if (top) state = top;
    });
    wrap("fillColor", (args) => {
      if (typeof args[0] === "string") state.fill = args[0];
      else unsupp("fillColor(non-string)");
      if (typeof args[1] === "number") state.opacity = args[1];
    });
    wrap("strokeColor", (args) => {
      if (typeof args[0] === "string") state.stroke = args[0];
      else unsupp("strokeColor(non-string)");
    });
    wrap("fillOpacity", (args) => {
      if (typeof args[0] === "number") state.opacity = args[0];
    });
    wrap("lineWidth", (args) => {
      if (typeof args[0] === "number") state.lineWidth = args[0];
    });
    wrap("lineCap", (args) => {
      const cap = CAPS[String(args[0])];
      if (cap) state.cap = cap;
      else unsupp("lineCap");
    });
    wrap("lineJoin", (args) => {
      const join = JOINS[String(args[0])];
      if (join) state.join = join;
      else unsupp("lineJoin");
    });

    // --- transforms
    const transform = (m: Matrix) => {
      state.ctm = multiply(state.ctm, m);
    };
    wrap("rotate", (args) => {
      const rad = ((args[0] as number) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      let x = 0;
      let y = 0;
      const origin = (args[1] as { origin?: [number, number] } | undefined)?.origin;
      if (origin) {
        [x, y] = origin;
        const x1 = x * cos - y * sin;
        const y1 = x * sin + y * cos;
        x -= x1;
        y -= y1;
      }
      transform([cos, sin, -sin, cos, x, y]);
    });
    wrap("translate", (args) => transform([1, 0, 0, 1, args[0] as number, args[1] as number]));
    wrap("scale", (args) => {
      const sx = args[0] as number;
      const sy = typeof args[1] === "number" ? args[1] : sx;
      if (typeof args[1] === "object" || typeof args[2] === "object") unsupp("scale(origin)");
      transform([sx, 0, 0, sy, 0, 0]);
    });
    flag("transform");

    // --- shapes
    wrap("rect", (args) => {
      const [x, y, w, h] = args as number[];
      pending = { kind: "rect", x: x!, y: y!, w: w!, h: h!, r: 0 };
    });
    wrap("roundedRect", (args) => {
      const [x, y, w, h, r] = args as number[];
      pending = { kind: "rect", x: x!, y: y!, w: w!, h: h!, r: typeof r === "number" ? r : 0 };
    });
    wrap("circle", (args) => {
      const [cx, cy, r] = args as number[];
      pending = { kind: "circle", cx: cx!, cy: cy!, r: r! };
    });
    wrap("path", (args) => {
      pending = { kind: "path", d: String(args[0]) };
      segments = [];
      segmentPoints = 0;
    });
    wrap("moveTo", (args) => {
      pending = null;
      segments = [`M ${num(args[0] as number)} ${num(args[1] as number)}`];
      segmentPoints = 1;
    });
    wrap("lineTo", (args) => {
      segments.push(`L ${num(args[0] as number)} ${num(args[1] as number)}`);
      segmentPoints += 1;
    });
    wrap("fill", (args) => {
      if (args[1] != null) unsupp("fill(rule)");
      if (typeof args[0] === "string" && /(even-?odd)|(non-?zero)/.test(args[0])) {
        unsupp("fill(rule)");
        paint("fill", undefined);
        return;
      }
      paint("fill", args[0]);
    });
    wrap("stroke", (args) => paint("stroke", args[0]));

    // --- images: the placed rectangle is computed the way pdfkit's image() does
    // The natural size comes from the image object pdfkit itself opens inside
    // image(); the tap must not open one (that would renumber the PDF's images).
    type Opened = { width: number; height: number; orientation?: number };
    let lastOpened: Opened | null = null;
    {
      const original = d.openImage as (...a: unknown[]) => unknown;
      d.openImage = function openImage(...args: unknown[]) {
        const result = original.apply(doc, args) as Opened;
        lastOpened = result;
        return result;
      };
    }
    const imageOp = (args: unknown[]) => {
      const [src, x0, y0, options] = args as [unknown, number, number, Record<string, unknown> | undefined];
      const o = options ?? {};
      const natural = lastOpened as Opened | null;
      if (!Buffer.isBuffer(src) || typeof x0 !== "number" || typeof y0 !== "number" || !natural) {
        unsupp("image(args)");
        return;
      }
      const { width, height } = natural;
      if (natural.orientation && natural.orientation !== 1) unsupp("image(orientation)");
      const optWidth = o.width as number | undefined;
      const optHeight = o.height as number | undefined;
      let w = optWidth || width;
      let h = optHeight || height;
      let box: [number, number] | null = null;
      if (optWidth && !optHeight) {
        h = height * (w / width);
      } else if (optHeight && !optWidth) {
        w = width * (h / height);
      } else if (o.scale) {
        w = width * (o.scale as number);
        h = height * (o.scale as number);
      } else if (o.fit || o.cover) {
        const [bw, bh] = (o.fit ?? o.cover) as [number, number];
        box = [bw, bh];
        const wider = width / height > bw / bh;
        // fit: the wider image is limited by the box width; cover: by its height
        if (wider === !!o.fit) {
          w = bw;
          h = bw / (width / height);
        } else {
          h = bh;
          w = bh * (width / height);
        }
      }
      let x = x0;
      let y = y0;
      if (box) {
        if (o.align === "center") x += box[0] / 2 - w / 2;
        else if (o.align === "right") x += box[0] - w;
        if (o.valign === "center") y += box[1] / 2 - h / 2;
        else if (o.valign === "bottom") y += box[1] - h;
      }
      if (!logoBuffer) logoBuffer = src;
      emit({ kind: "image", x, y, w, h, key: "logo" });
    };
    {
      const original = d.image as (...a: unknown[]) => unknown;
      d.image = function image(...args: unknown[]) {
        const topLevel = depth === 0;
        lastOpened = null;
        depth += 1;
        let result: unknown;
        try {
          result = original.apply(doc, args);
        } finally {
          depth -= 1;
        }
        if (topLevel) imageOp(args);
        return result;
      };
    }

    // --- text: one op per wrapped line
    wrap("_fragment", (args) => {
      const [rawText, x0, y, options] = args as [string, number, number, Record<string, unknown>];
      const text = `${rawText}`.replace(/\n/g, "").replace(/\s+$/, "");
      if (text.length === 0) return;
      const o = options ?? {};
      if (o.link != null || o.goTo != null || o.destination != null) unsupp("text(link)");
      if (o.underline || o.strike) unsupp("text(underline)");
      if (o.oblique) unsupp("text(oblique)");
      if (o.stroke || o.fill) unsupp("text(stroke)");
      if (o.wordSpacing) unsupp("text(wordSpacing)");
      if (o.horizontalScaling && o.horizontalScaling !== 100) unsupp("text(horizontalScaling)");
      if (o.align === "justify") unsupp("text(justify)");
      if (o.baseline != null && o.baseline !== "alphabetic" && typeof o.baseline !== "undefined") {
        // pdfkit's default is the font ascender below y; any explicit baseline differs.
        unsupp("text(baseline)");
      }
      const spacing = (o.characterSpacing as number | undefined) ?? 0;
      const width = (d.widthOfString as unknown as (s: string, opts: unknown) => number).call(doc, text, o);
      let x = x0;
      if (o.width) {
        if (o.align === "right") x += (o.lineWidth as number) - width;
        else if (o.align === "center") x += (o.lineWidth as number) / 2 - (o.textWidth as number) / 2;
      }
      const ascender = d._font?.ascender ?? 0;
      const size = d._fontSize;
      if (!fontName) unsupp("text(font)");
      if (!fonts.includes(fontName)) fonts.push(fontName);
      emit({
        kind: "text",
        x,
        baseline: y + (ascender / 1000) * size,
        text,
        font: fontName,
        size,
        color: state.fill,
        opacity: state.opacity,
        spacing,
        width,
      });
    });

    // --- pages
    // The tap's own pageAdded listener is registered before the renderer's
    // (the notes continuation draws inside that event), so the current page
    // is already the new one when the renderer's listener runs. It also
    // covers the addPage pdfkit issues itself inside text().
    {
      const original = d.addPage as (...args: unknown[]) => unknown;
      d.addPage = function addPage(...args: unknown[]) {
        const before = depth;
        depth += 1; // pdfkit's own transform() inside addPage is not the renderer's
        try {
          return original.apply(doc, args);
        } finally {
          depth = before;
        }
      };
    }
    doc.on("pageAdded", () => {
      // 'pageAdded' is emitted inside addPage, and renderers draw in their
      // listener (continuation banner): that is drawing, so observe it.
      depth = 0;
      current = pages.length;
      pages.push([]);
      state.ctm = IDENTITY;
      pending = null;
      segments = [];
      segmentPoints = 0;
    });
    {
      const original = d.switchToPage as (...a: unknown[]) => unknown;
      d.switchToPage = function switchToPage(...args: unknown[]) {
        const result = original.apply(doc, args);
        current = args[0] as number;
        if (!pages[current]) pages[current] = [];
        return result;
      };
    }

    // --- drawing calls the display list cannot express
    for (const name of [
      "ellipse",
      "polygon",
      "bezierCurveTo",
      "quadraticCurveTo",
      "closePath",
      "clip",
      "dash",
      "undash",
      "link",
      "goTo",
      "underline",
      "strike",
      "fillAndStroke",
      "opacity",
      "strokeOpacity",
      "linearGradient",
      "radialGradient",
      "miterLimit",
    ]) {
      flag(name);
    }
  };

  return {
    attach,
    mark(id, bounds, page) {
      regions.push({ id, page: page ?? current, x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h });
    },
    unsupported,
    finish() {
      const logo = logoBuffer ? imageDataUri(logoBuffer) : null;
      return {
        v: 1,
        pageSize,
        pages,
        regions,
        fonts,
        ...(logoBuffer && logo
          ? { logo: { hash: createHash("sha256").update(logoBuffer).digest("hex").slice(0, 16), dataUri: logo } }
          : {}),
        unsupported,
      };
    },
  };
}
