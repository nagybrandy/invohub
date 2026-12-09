// components/assistant/AssistantLauncherButton.tsx
// The AI button right of the bell (owner request 2026-12-09), in the desktop top bar and the
// phone header: the InvoHub AI mark. It opens the assistant by the resume rule (from 1280 px
// as the right-side panel) and, pressed again, closes it. A dot shows while a conversation is
// in progress. Renders nothing unless the server says the assistant is on for this user.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useAssistantHost } from "@/components/assistant/AssistantHost";
import { AiMark } from "@/components/brand/AiMark";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";

export function AssistantLauncherButton({ testID = "assistant-launcher" }: { testID?: string }) {
  const { t } = useTranslation();
  const host = useAssistantHost();
  if (!host?.available) return null;
  const inProgress = host.current != null;
  const title = host.current?.title || t("assistant.launcher.inProgress");
  return (
    <Pressable
      testID={testID}
      onPress={() => host.toggle()}
      accessibilityRole="button"
      accessibilityLabel={inProgress ? t("assistant.launcher.resumeLabel", { title }) : t("assistant.launcher.button")}
      accessibilityState={{ expanded: host.isOpen }}
      {...({ "aria-expanded": host.isOpen } as Record<string, unknown>)}
      className={`relative h-[34px] phone:h-10 flex-row items-center justify-center rounded-control px-1.5 ${
        host.isOpen ? "bg-primary-wash" : "data-[hover=true]:bg-neutral-wash"
      }`}
    >
      <AiMark size={20} testID={`${testID}-mark`} />
      {inProgress ? (
        <Box
          testID={`${testID}-dot`}
          accessibilityElementsHidden
          importantForAccessibility="no"
          className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full border border-surface bg-primary"
        />
      ) : null}
    </Pressable>
  );
}
