// components/assistant/cards/CardHeader.tsx
// Shared card header: 28 px roundel with a 16 px icon, bold title, optional meta.
import type { LucideIcon } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { useIconColors } from "@/lib/theme/icon-colors";

export type CardHeaderProps = {
  icon: LucideIcon;
  title: string;
  meta?: string;
  tone?: "default" | "neutral" | "danger";
};

export function CardHeader({ icon: Icon, title, meta, tone = "default" }: CardHeaderProps) {
  const icons = useIconColors();
  const bg = tone === "danger" ? "bg-err-wash" : tone === "neutral" ? "bg-neutral-wash" : "bg-primary-wash";
  const color = tone === "danger" ? icons.destructive : tone === "neutral" ? icons.muted : icons.primary;
  return (
    <Box className="flex-row items-center gap-2.5">
      <Box className={`h-7 w-7 items-center justify-center rounded-full ${bg}`}>
        <Icon size={16} color={color} />
      </Box>
      <Text accessibilityRole="header" className="flex-1 font-heading text-sm font-bold text-ink">
        {title}
      </Text>
      {meta ? <Text className="text-xs text-muted-ink">{meta}</Text> : null}
    </Box>
  );
}
