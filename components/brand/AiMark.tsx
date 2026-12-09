// components/brand/AiMark.tsx
// The InvoHub AI mark (owner pick 2026-12-09, option B): the real InvoHub "H" mark (the same
// asset as the sidebar logo, unchanged) with a small "AI" set in the H's top-right corner, in
// the mark's own blue. Every assistant entry point uses this one mark (top-bar button, phone
// header button, the assistant header, the "AI-beszélgetések" menu row, the empty chat).
// Decorative: the button or row around it carries the accessible name.
import * as React from "react";
// Plain RN View/Text: the sizes are computed, and the gluestack web wrappers drop `style`.
import { Text, View } from "react-native";
import { BrandMark, BRAND_MARK_ASPECT } from "@/components/marketing/BrandLogo";

const BLUE = { onLight: "#3B6FE0", onDark: "#8FB0FF" } as const;

export type AiMarkProps = {
  /** Height of the InvoHub mark in px; the "AI" scales with it. */
  size?: number;
  /** On the navy sidebar the "AI" uses the light brand blue. */
  tone?: "onLight" | "onDark";
  /** Icon slots: the box is only the H's width, so the mark lines up with the other icons; the "AI" hangs into the gap. */
  compact?: boolean;
  testID?: string;
};

export function AiMark({ size = 20, tone = "onLight", compact = false, testID = "ai-mark" }: AiMarkProps) {
  const h = Math.max(12, Math.round(size));
  const markW = Math.round(h * BRAND_MARK_ASPECT);
  const fontSize = Math.max(8, Math.round(h * 0.5));
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...({ "aria-hidden": true } as Record<string, unknown>)}
      // The "AI" hangs off the H's top-right corner: reserve its width so nothing overlaps it
      // (compact: it hangs into the gap beside the icon slot instead).
      style={{ flexDirection: "row", alignItems: "flex-start", overflow: "visible", height: h, width: compact ? markW : markW + Math.round(fontSize * 1.05) }}
    >
      <BrandMark size={h} labelled={false} testID={`${testID}-logo`} />
      <Text
        testID={`${testID}-label`}
        style={{
          // Tucked into the H's top-right corner.
          marginLeft: -Math.round(h * 0.06),
          marginTop: -Math.round(h * 0.1),
          fontFamily: "Stack Sans Notch",
          fontWeight: "800",
          color: BLUE[tone],
          fontSize,
          lineHeight: Math.round(fontSize * 1.1),
          letterSpacing: -0.2,
        }}
      >
        AI
      </Text>
    </View>
  );
}

/**
 * The mark in an icon slot (menu rows on the navy sidebar / light sheets); colour is ignored.
 * It takes the slot's width (the H is as wide as the other icons), so the row's label lines up.
 */
export function AiMarkIcon({ size = 18, tone = "onLight" }: { size?: number; color?: string; tone?: "onLight" | "onDark" }) {
  return <AiMark size={Math.round(size / BRAND_MARK_ASPECT)} tone={tone} compact testID="ai-mark-icon" />;
}

export function AiMarkIconOnDark(props: { size?: number; color?: string }) {
  return <AiMarkIcon {...props} tone="onDark" />;
}
