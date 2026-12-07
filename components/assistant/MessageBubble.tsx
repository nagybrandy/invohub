// components/assistant/MessageBubble.tsx
// Assistant bubbles render the formatting subset of lib/assistant/rich-text.ts
// (paragraphs, bullets, numbered lists, **bold**) as Text nodes only: never
// HTML, links or images. User bubbles stay plain. Only assistant bubbles are
// live regions (the user's own text is not re-announced).
import * as React from "react";
import { AttachmentChip } from "@/components/assistant/AttachmentChip";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { AttachmentInfo } from "@/hooks/useAssistant";
import { parseRichText, type RichLine } from "@/lib/assistant/rich-text";

const BODY = "text-sm leading-[1.45] text-ink";

function Line({ spans }: { spans: RichLine }) {
  return (
    <Text className={BODY}>
      {spans.map((s, i) =>
        s.bold ? (
          // size + the body classes again: the Text default (md, 16 px) would otherwise win over the parent's 14 px.
          <Text key={i} testID="assistant-rich-bold" size="sm" className={`${BODY} font-semibold`}>
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
    </Text>
  );
}

/** The parsed blocks of an assistant answer. Exported for the tests and other read-only surfaces. */
export function RichText({ text }: { text: string }) {
  const blocks = React.useMemo(() => parseRichText(text), [text]);
  return (
    <VStack className="gap-2">
      {blocks.map((block, b) => {
        if (block.type === "paragraph") {
          return (
            <VStack key={b} className="gap-0.5">
              {block.lines.map((line, i) => (
                <Line key={i} spans={line} />
              ))}
            </VStack>
          );
        }
        const numbered = block.type === "numbered";
        return (
          <VStack key={b} className="gap-1" testID={numbered ? "assistant-rich-numbered" : "assistant-rich-bullets"}>
            {block.items.map((item, i) => (
              <HStack key={i} className="items-start gap-2">
                <Text className={`${BODY} ${numbered ? "min-w-[18px] text-right text-muted-ink" : "text-muted-ink"}`} aria-hidden>
                  {numbered ? `${block.start + i}.` : "•"}
                </Text>
                <Box className="min-w-0 flex-1">
                  <Line spans={item} />
                </Box>
              </HStack>
            ))}
          </VStack>
        );
      })}
    </VStack>
  );
}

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
      {user ? <Text className="text-sm leading-[1.45] text-primary-foreground">{text}</Text> : <RichText text={text} />}
    </Box>
  );
}
