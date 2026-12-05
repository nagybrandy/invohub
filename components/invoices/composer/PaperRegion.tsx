// components/invoices/composer/PaperRegion.tsx
// One clickable region of the composer's paper (spec §2.3, §7). A real button
// whose accessible name carries the state ("Vevő — kötelező, még hiányzik"), so
// the red state is never colour only: red outline + a square "!" badge + a
// visible message naming what is needed.
import * as React from "react";
import { View as RNView } from "react-native";
import { Lock } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import type { RegionStatus } from "@/components/invoices/composer/composer-regions";

export type PaperRegionProps = {
  /** Region id, also the testID suffix: `composer-region-<id>`. */
  id: string;
  /** Plain name of the field ("Vevő"). */
  label: string;
  status: RegionStatus;
  /** Accessible text of the state ("kötelező, még hiányzik"); omitted for a plain filled region. */
  stateText?: string;
  /** Visible message under the region for missing / error. */
  message?: string;
  /** The "ALAP" tag text for the default state. */
  defaultTag?: string;
  active?: boolean;
  /** Hit-area height in paper px: 44 / zoom, so the target is 44px on screen however far the paper is scaled down. */
  minTargetPx?: number;
  onPress: () => void;
  children: React.ReactNode;
};

const OUTLINE: Record<RegionStatus, string> = {
  filled: "border border-transparent data-[hover=true]:border-dashed data-[hover=true]:border-primary",
  default: "border border-transparent border-b-dotted border-b-primary data-[hover=true]:border-dashed",
  missing: "border-2 border-[#B3261E] bg-[#FEF4F3]/60",
  error: "border-[3px] border-[#B3261E] bg-[#FEF4F3]/60",
  locked: "border border-transparent",
};

export const PaperRegion = React.forwardRef<unknown, PaperRegionProps>(function PaperRegion(
  { id, label, status, stateText, message, defaultTag, active = false, minTargetPx = 44, onPress, children },
  ref
) {
  const red = status === "missing" || status === "error";
  const accessibleName = stateText ? `${label} — ${stateText}` : label;
  return (
    <Pressable
      ref={ref as never}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibleName}
      accessibilityHint={message}
      aria-invalid={red || undefined}
      aria-required={red || undefined}
      testID={`composer-region-${id}`}
      className={`relative flex-grow self-stretch justify-center rounded-sm ${active ? "border-2 border-solid border-primary" : OUTLINE[status]}`}
    >
      <RNView style={{ minHeight: minTargetPx, justifyContent: "center" }} testID={`composer-region-target-${id}`}>
        {children}
      </RNView>
      {red ? (
        <Box
          className="absolute -right-1.5 -top-1.5 h-[18px] w-[18px] items-center justify-center rounded-sm bg-[#B3261E]"
          testID={`composer-region-badge-${id}`}
        >
          <Text className="text-[12px] font-bold leading-[14px] text-white">!</Text>
        </Box>
      ) : null}
      {status === "default" && defaultTag ? (
        <Text className="mt-0.5 self-start rounded bg-neutral-wash px-1 text-[7px] font-bold text-muted-ink" testID={`composer-region-default-${id}`}>
          {defaultTag}
        </Text>
      ) : null}
      {status === "locked" ? (
        <Box className="absolute right-0 top-0" testID={`composer-region-lock-${id}`}>
          <Lock size={9} color="#666666" />
        </Box>
      ) : null}
      {red && message ? (
        <Text className="mt-0.5 text-[9px] font-semibold text-[#8C1D18]" testID={`composer-region-message-${id}`}>
          {message}
        </Text>
      ) : null}
    </Pressable>
  );
});
