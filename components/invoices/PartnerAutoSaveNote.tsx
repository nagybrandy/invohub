// components/invoices/PartnerAutoSaveNote.tsx
// Board `PartnerAutosave`: the quiet "we save this partner for you" note.
// Presentational — used under the filled partner card in the composer
// ("willSave") and on the post-issue screen ("inlineNote" + open link).
import * as React from "react";
import { UserRound } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { useIconColors } from "@/lib/theme/icon-colors";

type Props = {
  text: string;
  /** Optional trailing action, e.g. "Megnyitás". */
  actionLabel?: string;
  actionAccessibilityLabel?: string;
  onAction?: () => void;
  testID?: string;
  /** Show the person icon on a blue-tint bar (post-issue); the composer's quiet line omits it. */
  withIcon?: boolean;
};

export function PartnerAutoSaveNote({ text, actionLabel, actionAccessibilityLabel, onAction, testID, withIcon }: Props) {
  const icons = useIconColors();
  return (
    <Box
      className={`mt-3 flex-row flex-wrap items-center gap-x-3 gap-y-1 rounded-card border px-4 py-3 ${
        withIcon ? "border-primary/20 bg-primary/10" : "border-line-strong bg-surface"
      }`}
      testID={testID}
    >
      {withIcon ? (
        <Box testID="partner-autosave-icon">
          <UserRound size={18} color={icons.primary} />
        </Box>
      ) : null}
      <Text className="flex-1 text-[13px] text-muted-ink">{text}</Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="link"
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          className="min-h-10 justify-center"
        >
          <Text className="text-[13px] font-semibold text-primary">{actionLabel}</Text>
        </Pressable>
      ) : null}
    </Box>
  );
}
