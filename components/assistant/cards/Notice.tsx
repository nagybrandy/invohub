// components/assistant/cards/Notice.tsx
// Inline notice used inside assistant cards (NAV line, results, errors, hints).
// Tokens only; text is never text-faint (3.4:1 on white).
import * as React from "react";
import { AlertTriangle, Check, Info, type LucideIcon } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { focusElement } from "@/lib/ui/focus-element";
import { useIconColors } from "@/lib/theme/icon-colors";

export type NoticeTone = "info" | "neutral" | "ok" | "err" | "warn";

const TONES: Record<NoticeTone, { box: string; text: string; icon: "primary" | "muted" | "ok" | "destructive" | "warn"; Icon: LucideIcon }> = {
  info: { box: "bg-primary-wash", text: "text-primary-ink", icon: "primary", Icon: Info },
  neutral: { box: "bg-neutral-wash", text: "text-muted-ink", icon: "muted", Icon: Info },
  ok: { box: "bg-ok-wash", text: "text-ok", icon: "ok", Icon: Check },
  err: { box: "bg-err-wash", text: "text-err", icon: "destructive", Icon: AlertTriangle },
  warn: { box: "bg-warn-wash", text: "text-warn", icon: "warn", Icon: AlertTriangle },
};

export type NoticeProps = {
  tone: NoticeTone;
  children: React.ReactNode;
  icon?: LucideIcon;
  testID?: string;
  accessibilityRole?: "alert";
  accessibilityLiveRegion?: "polite" | "assertive" | "none";
  /** Take focus on mount (the result that replaces a card's buttons). */
  focusOnMount?: boolean;
};

export function Notice({ tone, children, icon, testID, accessibilityRole, accessibilityLiveRegion, focusOnMount = false }: NoticeProps) {
  const icons = useIconColors();
  const ref = React.useRef<unknown>(null);
  const spec = TONES[tone];
  const Icon = icon ?? spec.Icon;

  React.useEffect(() => {
    if (focusOnMount) focusElement(ref.current);
  }, [focusOnMount]);

  // tabIndex -1: focusable by script (web) without joining the tab order.
  const focusProps = focusOnMount ? ({ tabIndex: -1, focusable: true } as Record<string, unknown>) : {};

  return (
    <Box
      ref={ref as never}
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLiveRegion={accessibilityLiveRegion}
      className={`flex-row items-start gap-2 rounded-control px-2.5 py-2 ${spec.box}`}
      {...focusProps}
    >
      <Box className="pt-0.5">
        <Icon size={14} color={icons[spec.icon]} />
      </Box>
      <Text className={`min-w-0 flex-1 text-[13px] leading-[1.4] ${spec.text}`}>{children}</Text>
    </Box>
  );
}
