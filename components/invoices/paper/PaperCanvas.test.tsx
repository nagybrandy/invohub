// PaperCanvas replays a display list one-to-one: one SVG element per op, with
// the numbers of the op, nothing re-computed.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PaperCanvas } from "@/components/invoices/paper/PaperCanvas";
import type { DisplayList, Op } from "@/lib/invoices/paper/display-list";

jest.mock("react-native-svg", () => {
  const R = require("react");
  const host = (name: string) => {
    const C = (props: Record<string, unknown>) => R.createElement(name, props, props.children);
    C.displayName = name;
    return C;
  };
  return {
    __esModule: true,
    default: host("Svg"),
    Svg: host("Svg"),
    Rect: host("Rect"),
    Line: host("Line"),
    Path: host("Path"),
    Circle: host("Circle"),
    G: host("G"),
    Image: host("SvgImage"),
    Text: host("SvgText"),
  };
});

// Every op kind must be handled by the switch in PaperCanvas: adding a kind to
// Op without handling it fails to compile here (and renderLeaf throws at runtime).
const ALL_KINDS: Record<Op["kind"], true> = { text: true, rect: true, line: true, path: true, circle: true, image: true, group: true };

const OPS: Op[] = [
  { kind: "rect", x: 10, y: 20, w: 30, h: 40, r: 4, fill: "#112233", lineWidth: 1, opacity: 1 },
  { kind: "rect", x: 1, y: 2, w: 3, h: 4, r: 0, stroke: "#445566", lineWidth: 0.75, opacity: 1 },
  { kind: "line", x1: 0, y1: 5, x2: 100, y2: 5, color: "#778899", lineWidth: 0.5 },
  {
    kind: "text",
    x: 42.5,
    baseline: 99.25,
    text: "Számla",
    font: "IHPaper-classic-head700",
    size: 15.75,
    color: "#E8590C",
    opacity: 0.5,
    spacing: 0.3,
    width: 61.2,
  },
  { kind: "image", x: 5, y: 6, w: 7, h: 8, key: "logo" },
  { kind: "path", d: "M 0 0 L 10 10", stroke: "#000000", lineWidth: 2, cap: "round", join: "round", opacity: 1 },
  { kind: "circle", cx: 5, cy: 6, r: 7, fill: "#222222", lineWidth: 1, cap: "butt", join: "miter", opacity: 1 },
  {
    kind: "group",
    transform: [0.9, -0.4, 0.4, 0.9, 10, 20],
    ops: [
      {
        kind: "text",
        x: 1,
        baseline: 2,
        text: "PISZKOZAT",
        font: "InvoHubSans-Bold",
        size: 79,
        color: "#E8590C",
        opacity: 0.07,
        spacing: 0,
        width: 300,
      },
    ],
  },
];

const LIST: DisplayList = { v: 1, pageSize: { w: 595.28, h: 841.89 }, pages: [OPS, [OPS[3]!]], regions: [], fonts: [] };

function render(props: Partial<React.ComponentProps<typeof PaperCanvas>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<PaperCanvas list={LIST} k={0.94} logoUri="data:image/png;base64,AAAA" {...props} />);
  });
  return tree;
}
const all = (tree: TestRenderer.ReactTestRenderer, type: string) => tree.root.findAll((n) => (n.type as unknown) === type);

describe("PaperCanvas", () => {
  it("knows every op kind", () => {
    expect(Object.keys(ALL_KINDS).sort()).toEqual(["circle", "group", "image", "line", "path", "rect", "text"]);
  });

  it("draws one Svg per page, sized k px per point, with the page's own viewBox", () => {
    const tree = render();
    const pages = all(tree, "Svg");
    expect(pages).toHaveLength(2);
    expect(pages[0]!.props.width).toBeCloseTo(595.28 * 0.94, 5);
    expect(pages[0]!.props.height).toBeCloseTo(841.89 * 0.94, 5);
    expect(pages[0]!.props.viewBox).toBe("0 0 595.28 841.89");
  });

  it("maps a text op to one SvgText with identical x, y, font, size, fill and textLength", () => {
    const text = all(render(), "SvgText").find((n) => n.props.children === "Számla")!;
    expect(text.props).toMatchObject({
      x: 42.5,
      y: 99.25,
      fontFamily: "IHPaper-classic-head700",
      fontSize: 15.75,
      fill: "#E8590C",
      fillOpacity: 0.5,
      letterSpacing: 0.3,
      textLength: 61.2,
      lengthAdjust: "spacing",
    });
  });

  it("maps rect / line / path / circle ops with their own numbers", () => {
    const tree = render();
    const rects = all(tree, "Rect").filter((n) => n.props.x !== 0 || n.props.width !== 595.28);
    expect(rects[0]!.props).toMatchObject({ x: 10, y: 20, width: 30, height: 40, rx: 4, fill: "#112233" });
    expect(rects[1]!.props).toMatchObject({ x: 1, y: 2, width: 3, height: 4, fill: "none", stroke: "#445566", strokeWidth: 0.75 });
    expect(all(tree, "Line")[0]!.props).toMatchObject({ x1: 0, y1: 5, x2: 100, y2: 5, stroke: "#778899", strokeWidth: 0.5 });
    expect(all(tree, "Path")[0]!.props).toMatchObject({ d: "M 0 0 L 10 10", stroke: "#000000", strokeLinecap: "round" });
    expect(all(tree, "Circle")[0]!.props).toMatchObject({ cx: 5, cy: 6, r: 7, fill: "#222222" });
  });

  it("one element per op: a group becomes a G with the CTM and its children inside", () => {
    const tree = render();
    expect(all(tree, "G")).toHaveLength(1);
    expect(all(tree, "G")[0]!.props.transform).toBe("matrix(0.9 -0.4 0.4 0.9 10 20)");
    const texts = all(tree, "SvgText");
    // page 1: text + group text; page 2: text
    expect(texts.map((n) => n.props.children)).toEqual(["Számla", "PISZKOZAT", "Számla"]);
  });

  it("draws the logo image only when a logo is known", () => {
    expect(all(render(), "SvgImage")[0]!.props).toMatchObject({ x: 5, y: 6, width: 7, height: 8, href: "data:image/png;base64,AAAA" });
    expect(all(render({ logoUri: null }), "SvgImage")).toHaveLength(0);
  });

  it("renders the overlay inside each page box", () => {
    const tree = render({ renderOverlay: (i) => <>{React.createElement("Overlay", { key: i, page: i })}</> });
    expect(all(tree, "Overlay").map((n) => n.props.page)).toEqual([0, 1]);
  });
});
