// components/invoices/composer/RegionHotspot.tsx
// One clickable region of the composer's paper (spec §2.3, §7). The paper
// itself is the real renderer's drawing (PaperCanvas); a hotspot is a real
// button laid over its rect, so it can never change the paper's layout. The
// state is never colour only: red outline + a square "!" badge + an accessible
// name carrying the state (the message lives in the rail and the editor, never
// over the printed text; only the in-flow chrome buttons show it)
// ("Vevő — kötelező, még hiányzik"). A default value is a dotted underline
// plus an "ALAP" pill; a locked one shows a lock.
//
// With a `rect` (screen px, page coordinates) it is absolutely positioned and
// its touch target reaches `slop` beyond the rect. Without one it is an
// in-flow button around `children` (the editor chrome: "+ Tétel", notes, …).
import * as React from "react";
import { Lock } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import type { HitSlop, HotspotRect } from "@/components/invoices/composer/composer-view";
import type { RegionStatus } from "@/components/invoices/composer/composer-regions";

export type RegionHotspotProps = {
  /** Region id, also the testID suffix: `composer-region-<id>`. */
  id: string;
  /** Distinct testID when one id has several rects (the issuer on a page, the due date). */
  testID?: string;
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
  /** Where on the page, in screen px. Omit for an in-flow chrome button. */
  rect?: HotspotRect;
  slop?: HitSlop;
  /** Paper scale (screen px per pt): the badge, tag and lock scale with it, clamped. */
  k?: number;
  /** A further rect of an id already shown: outline only, no badge / message / tag (they would repeat). */
  secondary?: boolean;
  /** In-flow chrome only: a 36px chip inside a 44px hit area (the PDF view toolbar). */
  inline?: boolean;
  onPress: () => void;
  children?: React.ReactNode;
};

const OUTLINE: Record<RegionStatus, string> = {
  filled: "border border-transparent",
  default: "border border-transparent",
  missing: "border-2 border-[#B3261E] bg-[#FEF4F3]/40",
  error: "border-[3px] border-[#B3261E] bg-[#FEF4F3]/40",
  locked: "border border-transparent",
};

/** The scale the overlay sizes are drawn for (the desktop paper scale, ~1.22). */
const K_REF = 1.22;
const NO_SLOP: HitSlop = { top: 0, right: 0, bottom: 0, left: 0 };

export const RegionHotspot = React.forwardRef<unknown, RegionHotspotProps>(function RegionHotspot(
  { id, testID, label, status, stateText, message, defaultTag, active = false, rect, slop = NO_SLOP, k = 1.3, secondary = false, inline = false, onPress, children },
  ref
) {
  const red = status === "missing" || status === "error";
  const accessibleName = stateText ? `${label} — ${stateText}` : label;
  const tid = testID ?? `composer-region-${id}`;
  const outline = `rounded-sm ${active ? "border-2 border-solid border-primary" : OUTLINE[status]}`;

  // Overlays sit at the rect's corner / below it, never over its printed text.
  const kk = k / K_REF;
  const badge = Math.round(Math.min(18, Math.max(12, 18 * kk)));
  const tagSmall = kk < 0.8;
  const lockSize = Math.round(Math.min(11, Math.max(7, 9 * kk)));
  const decorations = secondary ? null : (
    <>
      {red ? (
        <Box
          className="absolute items-center justify-center rounded-sm bg-[#B3261E]"
          style={{ width: badge, height: badge, right: -badge * 0.6, top: -badge * 0.75 }}
          testID={`composer-region-badge-${id}`}
        >
          <Text className="text-[12px] font-bold leading-[14px] text-white">!</Text>
        </Box>
      ) : null}
      {status === "default" ? (
        <Box
          className="absolute inset-x-0 -bottom-px border-t border-dotted border-primary"
          testID={`composer-region-underline-${id}`}
        />
      ) : null}
      {status === "default" && defaultTag ? (
        // Web `Text` drops `style`: the position is the wrapper Box's, the size a class.
        <Box
          className="absolute left-0"
          style={rect ? { top: rect.h + 1 } : { bottom: -12 }}
          testID={`composer-region-defaultbox-${id}`}
        >
          <Text
            className={`rounded bg-neutral-wash px-1 font-bold text-muted-ink ${tagSmall ? "text-[7px]" : "text-[8px]"}`}
            testID={`composer-region-default-${id}`}
          >
            {defaultTag}
          </Text>
        </Box>
      ) : null}
      {status === "locked" ? (
        <Box className="absolute" style={{ right: -lockSize - 2, top: 0 }} testID={`composer-region-lock-${id}`}>
          <Lock size={lockSize} color="#666666" />
        </Box>
      ) : null}
    </>
  );
  const messageNode =
    !rect && !secondary && red && message ? (
      <Text className="mt-0.5 rounded bg-[#FEF4F3] px-1 text-[10px] font-semibold text-[#8C1D18]" testID={`composer-region-message-${id}`}>
        {message}
      </Text>
    ) : null;

  if (!rect && inline) {
    const chipOutline = red
      ? OUTLINE[status]
      : `border ${active ? "border-2 border-primary" : "border-line-strong"} bg-surface`;
    return (
      <Pressable
        ref={ref as never}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibleName}
        accessibilityHint={message}
        testID={tid}
        className="min-h-11 justify-center"
      >
        <Box className={`h-9 flex-row items-center gap-1.5 rounded-control px-3 ${chipOutline}`}>
          {children}
          {red ? (
            <Box
              className="h-4 w-4 items-center justify-center rounded-sm bg-[#B3261E]"
              testID={`composer-region-badge-${id}`}
            >
              <Text className="text-[12px] font-bold leading-[14px] text-white">!</Text>
            </Box>
          ) : null}
        </Box>
      </Pressable>
    );
  }

  if (!rect) {
    // Editor chrome, in the page flow.
    return (
      <Pressable
        ref={ref as never}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibleName}
        accessibilityHint={message}
        testID={tid}
        className={`relative min-h-11 self-stretch justify-center ${outline}`}
      >
        {children}
        {decorations}
        {messageNode}
      </Pressable>
    );
  }

  return (
    <Pressable
      ref={ref as never}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibleName}
      accessibilityHint={message}
      aria-invalid={red || undefined}
      aria-required={red || undefined}
      testID={tid}
      className="absolute"
      style={{
        left: rect.x - slop.left,
        top: rect.y - slop.top,
        width: rect.w + slop.left + slop.right,
        height: rect.h + slop.top + slop.bottom,
      }}
    >
      <Box
        className={`pointer-events-none absolute ${outline}`}
        style={{ left: slop.left, top: slop.top, width: rect.w, height: rect.h }}
        testID={`composer-region-box-${id}`}
      >
        {decorations}
      </Box>
    </Pressable>
  );
});
