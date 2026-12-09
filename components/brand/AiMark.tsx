// components/brand/AiMark.tsx
// The InvoHub AI mark (owner request 2026-12-09): the InvoHub "H" ribbon logo with a highlighted
// "AI" label beside it. Every assistant entry point uses this one mark (top-bar button, phone
// header button, the assistant header, the "AI-beszélgetések" menu row, the empty chat), so
// "AI" always looks the same in the app. Decorative by default: the button or row around it
// carries the accessible name.
import * as React from "react";
import { BrandMark } from "@/components/marketing/BrandLogo";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";

export type AiMarkProps = {
  /** Height of the logo in px; the "AI" label scales with it. */
  size?: number;
  testID?: string;
};

export function AiMark({ size = 20, testID = "ai-mark" }: AiMarkProps) {
  const fontSize = Math.max(9, Math.round(size * 0.55));
  return (
    <HStack
      testID={testID}
      className="items-center gap-1"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...({ "aria-hidden": true } as Record<string, unknown>)}
    >
      <BrandMark size={size} labelled={false} testID={`${testID}-logo`} />
      <Text
        testID={`${testID}-label`}
        className="rounded-[5px] bg-primary px-1 font-heading font-bold text-white"
        style={{ fontSize, lineHeight: Math.round(fontSize * 1.35) }}
      >
        AI
      </Text>
    </HStack>
  );
}

/** The mark in an icon slot (menu rows): takes the slot's size; colour is ignored (the mark is full colour). */
export function AiMarkIcon({ size = 18 }: { size?: number; color?: string }) {
  return <AiMark size={Math.round(size * 0.9)} testID="ai-mark-icon" />;
}
