// components/assistant/DictationProvider.web.tsx
// Web: owns the dictation session (MediaRecorder, mic stream, transcribe request) above the
// assistant's dialog / docked-panel switch, so toggling the dock (which remounts the composer)
// does not end a recording or a transcription. The composer only subscribes (useDictation) and
// the transcript goes through its kept draft; nothing is ever sent by itself.
// Close behaviour: when `active` turns false (the assistant was really closed) the recording is
// cancelled (recorder and mic tracks stopped) and an in-flight transcription's result is
// discarded; a changed `sessionKey` (another conversation) ends it the same way. Unmounting the provider (sign-out) releases the mic the same way.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { DictationSessionContext, useDictationController, type SharedDictation } from "@/hooks/useDictation.web";

export function DictationProvider({ active, sessionKey, children }: { active: boolean; sessionKey?: string; children: React.ReactNode }) {
  const { i18n } = useTranslation();
  const listener = React.useRef<((text: string) => void) | null>(null);
  const pending = React.useRef<string[]>([]);
  const dictation = useDictationController({
    language: i18n?.language,
    onText: (text) => {
      if (listener.current) listener.current(text);
      else pending.current.push(text);
    },
  });
  const subscribe = React.useCallback((fn: (text: string) => void) => {
    listener.current = fn;
    for (const text of pending.current.splice(0)) fn(text);
    return () => {
      if (listener.current === fn) listener.current = null;
    };
  }, []);

  const cancelRef = React.useRef(dictation.cancel);
  cancelRef.current = dictation.cancel;
  const dismissRef = React.useRef(dictation.dismiss);
  dismissRef.current = dictation.dismiss;
  React.useEffect(() => {
    if (!active) {
      pending.current = [];
      cancelRef.current();
      dismissRef.current(); // no stale error / denied banner on reopen
    }
  }, [active]);
  // Another conversation took the composer (new chat / open chat): end the dictation, deliver nothing.
  const lastKey = React.useRef(sessionKey);
  React.useEffect(() => {
    if (lastKey.current === sessionKey) return;
    lastKey.current = sessionKey;
    pending.current = [];
    cancelRef.current();
  }, [sessionKey]);

  // Stable identity unless something the composer renders changed.
  const value = React.useMemo<SharedDictation>(
    () => ({ dictation, subscribe }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dictation.supported, dictation.state, dictation.error, dictation.elapsedMs, dictation.level, dictation.start, dictation.stop, dictation.cancel, dictation.dismiss, subscribe],
  );
  return <DictationSessionContext.Provider value={value}>{children}</DictationSessionContext.Provider>;
}
