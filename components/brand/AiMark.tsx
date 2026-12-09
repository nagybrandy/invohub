// components/brand/AiMark.tsx
// The InvoHub AI mark (owner request 2026-12-09): the InvoHub "H" ribbon and the letters "AI"
// fused into one logo: the A leans with the H's ribbons, tucks into its right leg and shares
// its blue gradient, so it reads as a single mark rather than an icon with a badge.
// Artwork: assets/brand/invohub-ai-mark.png (rendered from the brand mark + Stack Sans Notch).
// Every assistant entry point uses this one mark (top-bar button, phone header button, the
// assistant header, the "AI-beszélgetések" menu row, the empty chat). Decorative: the button
// or row around it carries the accessible name.
import * as React from "react";
import { Image } from "react-native";
import { Box } from "@/components/ui/box";

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const AI_MARK_SOURCE = require("@/assets/brand/invohub-ai-mark.png");
/** Width / height of the artwork (449 x 230 px). */
export const AI_MARK_ASPECT = 449 / 230;

export type AiMarkProps = {
  /** Rendered height in px. */
  size?: number;
  testID?: string;
};

export function AiMark({ size = 20, testID = "ai-mark" }: AiMarkProps) {
  const height = Math.max(12, Math.round(size));
  return (
    <Box
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...({ "aria-hidden": true } as Record<string, unknown>)}
    >
      <Image
        testID={`${testID}-image`}
        source={AI_MARK_SOURCE}
        resizeMode="contain"
        style={{ height, width: Math.round(height * AI_MARK_ASPECT) }}
      />
    </Box>
  );
}

/** The mark in an icon slot (menu rows): takes the slot's size; colour is ignored (the mark is full colour). */
export function AiMarkIcon({ size = 18 }: { size?: number; color?: string }) {
  return <AiMark size={Math.round(size * 0.95)} testID="ai-mark-icon" />;
}
