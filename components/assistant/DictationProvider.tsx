// components/assistant/DictationProvider.tsx
// Native: no dictation in v1 (hooks/useDictation.ts), so nothing to own. Web: DictationProvider.web.tsx.
import * as React from "react";

export function DictationProvider({ children }: { active: boolean; sessionKey?: string; children: React.ReactNode }) {
  return <>{children}</>;
}
