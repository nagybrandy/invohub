// hooks/useDictation.ts
// Native: no dictation in v1 (plan 2026-12-07 §5). `expo-audio` is not installed and would need a
// new native build, so the composer's mic button is not rendered. Web is hooks/useDictation.web.ts.
import { UNSUPPORTED_DICTATION, type Dictation, type DictationOptions } from "@/lib/assistant/dictation";

export function useDictation(_options: DictationOptions): Dictation {
  return UNSUPPORTED_DICTATION;
}
