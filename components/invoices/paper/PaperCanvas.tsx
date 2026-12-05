// components/invoices/paper/PaperCanvas.tsx
// Replays a display list (lib/invoices/paper/display-list.ts) of the REAL
// invoice renderer as SVG: one <Svg viewBox> per A4 page, one SVG element per
// op, numbers copied as they are. A text line is forced to the exact width the
// PDF measured (textLength), so a different glyph shaper cannot move anything.
// Nothing here knows about regions or editing: the composer draws its
// hotspots over a page through `renderOverlay`. The paper is white in dark mode.
import * as React from "react";
import { View } from "react-native";
import Svg, { Circle, G, Image as SvgImage, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import type { DisplayList, LeafOp, Op } from "@/lib/invoices/paper/display-list";

export const PAGE_GAP_PX = 12;

type Props = {
  list: DisplayList;
  /** Screen px per PDF point. */
  k: number;
  /** data: URI of the logo the `image` ops refer to. */
  logoUri: string | null;
  /** Absolutely positioned content over page `index` (same size as the page). */
  renderOverlay?: (pageIndex: number) => React.ReactNode;
  accessibilityLabel?: string;
  testID?: string;
};

function assertNever(op: never): never {
  throw new Error(`PaperCanvas: unknown display-list op ${JSON.stringify(op)}`);
}

function paint(fill: string | undefined, stroke: string | undefined) {
  return fill ? { fill } : { fill: "none", stroke };
}

function renderLeaf(op: LeafOp, key: string, logoUri: string | null): React.ReactNode {
  switch (op.kind) {
    case "text":
      return (
        <SvgText
          key={key}
          x={op.x}
          y={op.baseline}
          fontFamily={op.font}
          fontSize={op.size}
          fill={op.color}
          fillOpacity={op.opacity}
          letterSpacing={op.spacing || undefined}
          textLength={op.width}
          lengthAdjust="spacing"
        >
          {op.text}
        </SvgText>
      );
    case "rect":
      return (
        <Rect
          key={key}
          x={op.x}
          y={op.y}
          width={op.w}
          height={op.h}
          rx={op.r || undefined}
          ry={op.r || undefined}
          {...paint(op.fill, op.stroke)}
          strokeWidth={op.stroke ? op.lineWidth : undefined}
          fillOpacity={op.fill ? op.opacity : undefined}
        />
      );
    case "line":
      return <Line key={key} x1={op.x1} y1={op.y1} x2={op.x2} y2={op.y2} stroke={op.color} strokeWidth={op.lineWidth} />;
    case "path":
      return (
        <Path
          key={key}
          d={op.d}
          {...paint(op.fill, op.stroke)}
          strokeWidth={op.stroke ? op.lineWidth : undefined}
          strokeLinecap={op.stroke ? op.cap : undefined}
          strokeLinejoin={op.stroke ? op.join : undefined}
          fillOpacity={op.fill ? op.opacity : undefined}
        />
      );
    case "circle":
      return (
        <Circle
          key={key}
          cx={op.cx}
          cy={op.cy}
          r={op.r}
          {...paint(op.fill, op.stroke)}
          strokeWidth={op.stroke ? op.lineWidth : undefined}
          strokeLinecap={op.stroke ? op.cap : undefined}
          strokeLinejoin={op.stroke ? op.join : undefined}
          fillOpacity={op.fill ? op.opacity : undefined}
        />
      );
    case "image":
      return logoUri ? <SvgImage key={key} x={op.x} y={op.y} width={op.w} height={op.h} href={logoUri} /> : null;
    default:
      return assertNever(op);
  }
}

function renderOp(op: Op, key: string, logoUri: string | null): React.ReactNode {
  if (op.kind === "group") {
    return (
      <G key={key} transform={`matrix(${op.transform.join(" ")})`}>
        {op.ops.map((child, i) => renderLeaf(child, `${key}.${i}`, logoUri))}
      </G>
    );
  }
  return renderLeaf(op, key, logoUri);
}

const Page = React.memo(function Page({
  ops,
  index,
  width,
  height,
  k,
  logoUri,
}: {
  ops: Op[];
  index: number;
  width: number;
  height: number;
  k: number;
  logoUri: string | null;
}) {
  return (
    <Svg width={width * k} height={height * k} viewBox={`0 0 ${width} ${height}`} testID={`paper-page-${index}`}>
      <Rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      {ops.map((op, i) => renderOp(op, `${index}.${i}`, logoUri))}
    </Svg>
  );
});

export function PaperCanvas({ list, k, logoUri, renderOverlay, accessibilityLabel, testID = "invoice-paper" }: Props) {
  const { w, h } = list.pageSize;
  return (
    <View className="gap-3" testID={testID} accessibilityLabel={accessibilityLabel}>
      {list.pages.map((ops, index) => (
        <View
          key={index}
          className="relative bg-white shadow-sm"
          style={{ width: w * k, height: h * k }}
          testID={`paper-page-box-${index}`}
        >
          <Page ops={ops} index={index} width={w} height={h} k={k} logoUri={logoUri} />
          {renderOverlay ? renderOverlay(index) : null}
        </View>
      ))}
    </View>
  );
}
