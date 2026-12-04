// components/marketing/BrandLogo.tsx
// InvoHub brand lockup (2026-12): the "H" ribbon mark plus the Stack Sans Notch
// wordmark "Invo" + "Hub", with "Hub" in brand blue.
//
// The mark is the owner-approved artwork (the reference logo recoloured into
// the InvoHub blues), shipped as assets/brand/invohub-mark.png. It is a
// full-colour mark that reads on both navy and light surfaces, so it has no
// per-tone variants. The invoice PDF keeps its own vector mark
// (lib/invoices/pdf-brand-mark.ts).
import * as React from "react";
import { Image } from "react-native";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";

export type BrandTone = "onDark" | "onLight";

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const BRAND_MARK_SOURCE = require("@/assets/brand/invohub-mark.png");
/** Width / height of the mark artwork (407 x 367 px including its padding). */
export const BRAND_MARK_ASPECT = 407 / 367;

type BrandMarkProps = {
  /** Rendered height in px. `height` is accepted as an alias. */
  size?: number;
  height?: number;
  /** Accepted for API compatibility; the colour mark works on every surface. */
  tone?: BrandTone;
  /** Decorative instances should pass `false` so screen readers skip them. */
  labelled?: boolean;
  testID?: string;
};

type BrandLogoProps = {
  tone?: BrandTone;
  height?: number;
  /** Kept for API compatibility with existing section imports. */
  variant?: "composed" | "lockup";
  /** Show the mark next to the wordmark. On by default. */
  withMark?: boolean;
  /** Show the wordmark; the collapsed sidebar shows the mark alone. On by default. */
  withWordmark?: boolean;
  testID?: string;
};

/** The InvoHub "H" ribbon mark. */
export function BrandMark({
  size,
  height,
  labelled = true,
  testID = "brand-mark",
}: BrandMarkProps) {
  const edge = Math.max(12, Math.round(size ?? height ?? 36));

  return (
    <Box
      testID={testID}
      accessibilityRole={labelled ? "image" : undefined}
      accessibilityLabel={labelled ? "InvoHub" : undefined}
      accessibilityElementsHidden={!labelled}
      importantForAccessibility={labelled ? "yes" : "no-hide-descendants"}
    >
      <Image
        source={BRAND_MARK_SOURCE}
        resizeMode="contain"
        style={{ height: edge, width: Math.round(edge * BRAND_MARK_ASPECT) }}
      />
    </Box>
  );
}

/**
 * The lockup used on every public page and the auth layout. `onDark` is for
 * the navy bands (white "Invo", cornflower "Hub"); `onLight` follows the page
 * ink with a primary-blue "Hub".
 */
export function BrandLogo({
  tone = "onDark",
  height = 32,
  withMark = true,
  withWordmark = true,
  testID = "brand-logo",
}: BrandLogoProps) {
  const invoInk = tone === "onDark" ? "text-white" : "text-ink";
  const hubInk = tone === "onDark" ? "text-cornflower" : "text-primary";
  const markHeight = Math.max(22, Math.round(height * 0.86));
  const fontSize = Math.max(18, Math.round(height * 0.64));
  const wordStyle = {
    fontSize,
    lineHeight: Math.round(fontSize * 1.1),
    letterSpacing: -0.3,
  };

  return (
    <HStack
      className="items-center gap-2"
      testID={testID}
      accessibilityLabel="InvoHub"
    >
      {withMark ? (
        <BrandMark
          size={markHeight}
          labelled={false}
          testID={`${testID}-mark`}
        />
      ) : null}
      {withWordmark ? (
        <HStack className="items-baseline">
          <Text
            testID={`${testID}-invo`}
            className={`font-heading font-bold ${invoInk}`}
            style={wordStyle}
          >
            Invo
          </Text>
          <Text
            testID={`${testID}-hub`}
            className={`font-heading font-bold ${hubInk}`}
            style={wordStyle}
          >
            Hub
          </Text>
        </HStack>
      ) : null}
    </HStack>
  );
}
