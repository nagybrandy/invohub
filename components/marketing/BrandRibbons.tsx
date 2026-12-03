// components/marketing/BrandRibbons.tsx
// The 2026-12 brand backdrop for navy surfaces: a deep radial navy wash, a
// primary-blue glow, and satin ribbons with fine flow lines (geometry in
// ribbon-geometry.ts). Absolutely positioned, inert and hidden from screen
// readers; static, so there is nothing for reduced-motion users to opt out of.
// The ribbons stay below text-contrast territory: the brightest stroke is a
// 1px hairline at most 22% pale blue.
import * as React from "react";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Box } from "@/components/ui/box";
import { RIBBON_VIEWBOX, ribbonGeometry } from "@/components/marketing/ribbon-geometry";

const PRIMARY = "#3F6BC4";
const CORNFLOWER = "#6495ED";
const PALE = "#D9E7FF";

const GEOMETRY = ribbonGeometry();

type BrandRibbonsProps = {
  /** Paint the radial navy wash under the ribbons (on by default). */
  backdrop?: boolean;
  /** 0–1 multiplier for the ribbons and glow. */
  intensity?: number;
  /** Unique per instance on one page: gradient ids are document-global on web. */
  id: string;
  className?: string;
  testID?: string;
};

export function BrandRibbons({
  backdrop = true,
  intensity = 1,
  id,
  className = "",
  testID = "brand-ribbons",
}: BrandRibbonsProps) {
  const g = (name: string) => `${name}-${id}`;
  const url = (name: string) => `url(#${g(name)})`;

  return (
    <Box
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${RIBBON_VIEWBOX.width} ${RIBBON_VIEWBOX.height}`}
        preserveAspectRatio="xMidYMid slice"
      >
        <Defs>
          <RadialGradient id={g("bg")} cx="0.8" cy="0.1" rx="1.1" ry="1" fx="0.8" fy="0.1">
            <Stop offset="0" stopColor="#22397A" />
            <Stop offset="0.45" stopColor="#131F4A" />
            <Stop offset="1" stopColor="#0B1433" />
          </RadialGradient>
          <RadialGradient id={g("gl")} cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor={PRIMARY} stopOpacity={0.55} />
            <Stop offset="1" stopColor={PRIMARY} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={g("mb")} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={PRIMARY} stopOpacity={0} />
            <Stop offset="0.35" stopColor={PRIMARY} stopOpacity={0.38} />
            <Stop offset="0.7" stopColor={CORNFLOWER} stopOpacity={0.42} />
            <Stop offset="1" stopColor={PALE} stopOpacity={0.12} />
          </LinearGradient>
          <LinearGradient id={g("sb")} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={CORNFLOWER} stopOpacity={0} />
            <Stop offset="0.5" stopColor={CORNFLOWER} stopOpacity={0.16} />
            <Stop offset="1" stopColor={PALE} stopOpacity={0.08} />
          </LinearGradient>
          <LinearGradient id={g("fl")} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={PALE} stopOpacity={0} />
            <Stop offset="0.45" stopColor={PALE} stopOpacity={0.22} />
            <Stop offset="0.8" stopColor="#FFFFFF" stopOpacity={0.18} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={g("ed")} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.05} />
          </LinearGradient>
        </Defs>
        {backdrop ? (
          <Rect x="0" y="0" width={RIBBON_VIEWBOX.width} height={RIBBON_VIEWBOX.height} fill={url("bg")} />
        ) : null}
        <Circle cx="1160" cy="150" r="460" fill={url("gl")} opacity={intensity} />
        <Path d={GEOMETRY.softBand} fill={url("sb")} opacity={intensity} />
        {GEOMETRY.softLines.map((line, index) => (
          <Path
            key={`s${index}`}
            d={line.d}
            stroke={url("fl")}
            strokeWidth={1}
            fill="none"
            opacity={line.opacity * intensity}
          />
        ))}
        <Path d={GEOMETRY.mainBand} fill={url("mb")} opacity={intensity} />
        {GEOMETRY.mainLines.map((line, index) => (
          <Path
            key={`m${index}`}
            d={line.d}
            stroke={url("fl")}
            strokeWidth={1}
            fill="none"
            opacity={line.opacity * intensity}
          />
        ))}
        <Path d={GEOMETRY.edge} stroke={url("ed")} strokeWidth={1.6} fill="none" opacity={intensity} />
      </Svg>
    </Box>
  );
}
