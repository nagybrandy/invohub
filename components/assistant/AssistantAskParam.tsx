// components/assistant/AssistantAskParam.tsx
// `?ask=<text>` on any signed-in URL (plan §4.2): puts a short static prompt in the assistant's
// composer through host.openWith (never sent; the composer's secret check applies) and removes
// the parameter. Its own component so only it, not the whole shell, re-renders with the chat.
import * as React from "react";
import { useGlobalSearchParams, useRouter } from "expo-router";
import { useAssistantHost } from "@/components/assistant/AssistantHost";
import { readAskParam } from "@/lib/assistant/launcher";

export function AssistantAskParam() {
  const host = useAssistantHost();
  const router = useRouter();
  const { ask } = useGlobalSearchParams<{ ask?: string | string[] }>();
  const available = host?.available === true;
  React.useEffect(() => {
    if (ask === undefined || !available || !host) return;
    const prompt = readAskParam(ask);
    if (prompt) host.openWith({ prompt });
    router.setParams({ ask: undefined } as never);
    // Runs once per parameter value, when the assistant is known to be on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, available]);
  return null;
}
