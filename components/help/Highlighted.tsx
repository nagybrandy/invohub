// components/help/Highlighted.tsx
// Renders HighlightSegment[] with the search highlight (bg #FFE9A8, text
// #212325, weight 600, radius 3 — never colour alone). `className` only.
import * as React from "react";
import { Text } from "@/components/ui/text";
import type { HighlightSegment } from "@/lib/search/global-search";

export function Highlighted({ segments, className = "" }: { segments: HighlightSegment[]; className?: string }) {
  return (
    <Text className={className}>
      {segments.map((segment, i) =>
        segment.match ? (
          <Text key={i} testID="help-highlight" className="rounded-[3px] bg-[#FFE9A8] font-semibold text-[#212325]">
            {segment.text}
          </Text>
        ) : (
          <React.Fragment key={i}>{segment.text}</React.Fragment>
        ),
      )}
    </Text>
  );
}
