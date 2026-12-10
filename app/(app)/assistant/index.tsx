// app/(app)/assistant/index.tsx
// "AI-beszélgetések" (owner request 2026-12-09): the assistant as a full page, with the chat
// list beside the chat. The same view the side panel's expand button opens; the shell's one
// assistant (AssistantHost) renders into <AssistantPageSlot />, so the running chat, the draft
// and the AI-consent gate are the same as in the panel. Collapse goes back to the panel, close
// leaves. With the assistant off for this user the page sends the person to Főoldal.
import { ActivityIndicator } from "react-native";
import { Redirect } from "expo-router";
import { AssistantPageSlot, useAssistantHost } from "@/components/assistant/AssistantHost";
import { Box } from "@/components/ui/box";
import { routes } from "@/lib/navigation";

export default function AssistantScreen() {
  const host = useAssistantHost();
  if (!host?.ready) {
    return (
      <Box className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator />
      </Box>
    );
  }
  if (!host.available) return <Redirect href={routes.dashboard} />;
  return (
    <Box className="min-h-0 flex-1 bg-surface">
      <AssistantPageSlot />
    </Box>
  );
}
