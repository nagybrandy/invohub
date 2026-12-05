// components/assistant/MessageBubble.tsx
// Plain-text bubble. Model output is never rendered as HTML, markdown links or
// images. Only assistant bubbles are live regions (the user's own text is not
// re-announced).
import { AttachmentChip } from "@/components/assistant/AttachmentChip";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import type { AttachmentInfo } from "@/hooks/useAssistant";

export function MessageBubble({
  role,
  text,
  attachment,
  previewUri,
}: {
  role: "user" | "assistant";
  text: string;
  attachment?: AttachmentInfo;
  previewUri?: string;
}) {
  const user = role === "user";
  return (
    <Box
      testID={`assistant-message-${role}`}
      accessibilityLiveRegion={user ? undefined : "polite"}
      className={
        user
          ? "max-w-[82%] gap-2 self-end rounded-[14px] rounded-br-[4px] bg-primary px-3.5 py-2.5"
          : "max-w-[88%] self-start rounded-[14px] rounded-bl-[4px] bg-neutral-wash px-3.5 py-2.5"
      }
    >
      {attachment ? <AttachmentChip state="ready" mime={attachment.mime} size={attachment.size} previewUri={previewUri} /> : null}
      <Text className={user ? "text-sm leading-[1.45] text-primary-foreground" : "text-sm leading-[1.45] text-ink"}>{text}</Text>
    </Box>
  );
}
