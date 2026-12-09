// components/assistant/AssistantComposer.tsx
// Pinned under the transcript (Sheet footer): one bordered box holding the attach button, the
// input, the mic and send (the same shape as the Főoldal "Mit szeretnél csinálni?" card), then the
// foot note. Enter sends. A message that looks like it carries a secret is NOT sent:
// it is cleared and the secure form is offered instead (secrets never go
// through the model; the server redacts the same patterns as a backstop).
// Dictation (web only, plan 2026-12-07 §5): the mic records, the server transcribes, and the text
// is appended to the draft. It is never sent automatically: the user reads it and presses send.
import * as React from "react";
import { ArrowUp, Lock, Mic, Paperclip, Square, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { AttachmentChip } from "@/components/assistant/AttachmentChip";
import { useKeptState } from "@/components/assistant/KeptState";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { AttachmentInfo } from "@/hooks/useAssistant";
import { useDictation } from "@/hooks/useDictation";
import { DICTATION_MAX_MS, formatClock } from "@/lib/assistant/dictation";
import type { SecureFormKind } from "@/lib/assistant/cards";
import { guessSecureKind, looksLikeSecret } from "@/lib/assistant/secret-guard";
import { LOGO_MAX_BYTES } from "@/lib/companies/logo-validation";
import { useIconColors } from "@/lib/theme/icon-colors";
import { markAutofocus } from "@/lib/ui/focus-trap";

export type ComposerAttach = {
  /** False where no file picker exists (native today): the paperclip is hidden. */
  supported: boolean;
  pick: () => Promise<string | null>;
  upload: (base64: string) => Promise<AttachmentInfo>;
};

export type AssistantComposerProps = {
  /** Rendered inside the transcript, right under the latest message (owner request 2026-12-09): no top rule, no own side padding. */
  inline?: boolean;
  onSend: (text: string, attachment?: AttachmentInfo) => void;
  sending: boolean;
  /** Daily token budget used up: the input is disabled. */
  budgetExhausted?: boolean;
  attach?: ComposerAttach;
  onSecureFormRequest?: (kind: SecureFormKind) => void;
  /**
   * Text handed over from the top-bar field when it looked like a secret: it is NOT sent. It sits in
   * the input with the usual warning and secure-form offer.
   */
  seedText?: string;
  /**
   * Where the draft is kept across a remount (docking moves the dialog in the tree). Changing it
   * gives an empty composer, like a new key did before.
   */
  keepPrefix?: string;
};

const MAX_CHARS = 4000;
/** The 44 px tap target (F18). */
const ICON_BUTTON = "h-11 w-11";
const LEVEL_BARS = [0.45, 0.8, 1, 0.7, 0.5];
// Class buckets instead of an inline style (web DOM rule, AGENTS.md §1).
const BAR_HEIGHTS = ["h-1", "h-2", "h-3", "h-4", "h-5"];
const barHeight = (value: number) => BAR_HEIGHTS[Math.min(BAR_HEIGHTS.length - 1, Math.floor(Math.max(0, value) * 1.6 * BAR_HEIGHTS.length))];

type Staged =
  | { state: "uploading"; previewUri?: string }
  | { state: "ready"; info: AttachmentInfo; previewUri?: string }
  | { state: "error"; code: string };

export function AssistantComposer({ onSend, sending, budgetExhausted = false, attach, onSecureFormRequest, seedText, keepPrefix = "composer", inline = false }: AssistantComposerProps) {
  const { t, i18n } = useTranslation();
  const icons = useIconColors();
  const [draft, setDraft] = useKeptState(`${keepPrefix}:draft`, "");
  const [dictated, setDictated] = useKeptState(`${keepPrefix}:dictated`, false);
  const inputRef = React.useRef<{ focus?: () => void } | null>(null);
  const dictation = useDictation({
    language: i18n?.language,
    onText: (text) => {
      setDraft((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text).slice(0, MAX_CHARS));
      setDictated(true);
      inputRef.current?.focus?.();
    },
  });
  // The web Sheet focuses the element marked data-autofocus when it opens. Gluestack's InputField
  // writes its own dataSet (data-focus, ...), which drops a dataSet passed in, so the marker goes
  // straight onto the DOM node. Native refs have no setAttribute: nothing happens there.
  const listening = dictation.state === "listening";
  // The input remounts when the listening row gives way to it again.
  React.useLayoutEffect(() => markAutofocus(inputRef.current), [listening]);
  const transcribing = dictation.state === "transcribing";
  const dictationBusy = listening || transcribing;
  // An upload that was still running when the composer remounted reports to the old copy, so
  // "uploading" is not restored (the chip would spin forever); the user attaches again.
  const [staged, setStaged] = useKeptState<Staged | null>(`${keepPrefix}:staged`, null);
  React.useEffect(() => {
    // On mount nothing in THIS copy is uploading yet, so an "uploading" here is stale.
    setStaged((prev) => (prev?.state === "uploading" ? null : prev));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [blocked, setBlocked] = useKeptState<SecureFormKind | null>(`${keepPrefix}:blocked`, null);

  // A seed fills the draft once; a remount with the same seed keeps what the user made of it.
  const [seedApplied, setSeedApplied] = useKeptState<string | undefined>(`${keepPrefix}:seed`, undefined);
  React.useEffect(() => {
    if (!seedText || seedText === seedApplied) return;
    setSeedApplied(seedText);
    setDraft(seedText);
    if (looksLikeSecret(seedText)) setBlocked(guessSecureKind(seedText));
  }, [seedText]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = staged?.state === "ready" ? staged.info : undefined;
  const canSend =
    !sending && !budgetExhausted && !dictationBusy && staged?.state !== "uploading" && (draft.trim() !== "" || !!ready);

  function submit() {
    if (!canSend) return;
    const value = draft.trim();
    if (looksLikeSecret(value)) {
      setBlocked(guessSecureKind(value));
      setDraft("");
      return;
    }
    setBlocked(null);
    setDictated(false);
    setDraft("");
    // A failed attachment stays until the user removes it; text still sends.
    if (staged?.state === "ready") setStaged(null);
    onSend(value || t("assistant.attach.defaultMessage"), ready);
  }

  async function pickAndUpload() {
    if (!attach || staged?.state === "uploading") return;
    const base64 = await attach.pick();
    if (!base64) return;
    // Cheap pre-check; the server validator is the real one.
    if (Math.ceil((base64.length * 3) / 4) > LOGO_MAX_BYTES) {
      setStaged({ state: "error", code: "tooLarge" });
      return;
    }
    setStaged({ state: "uploading" });
    try {
      const info = await attach.upload(base64);
      const previewUri = info.mime === "image/svg+xml" ? undefined : `data:${info.mime};base64,${base64}`;
      setStaged({ state: "ready", info, previewUri });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setStaged({ state: "error", code: code ?? "failed" });
    }
  }

  return (
    <VStack
      testID="assistant-composer"
      className={inline ? "gap-2 pt-1" : "gap-2 border-t border-line bg-surface px-4 pb-3 pt-3 phone:px-3 phone:pt-2.5"}
    >
      {blocked ? (
        <Box testID="assistant-secret-blocked" accessibilityRole="alert" className="gap-2">
          <Notice tone="warn">{t("assistant.secret.blocked")}</Notice>
          <Button
            variant="secondary"
            size="md"
            className="phone:h-11"
            testID="assistant-secret-open-form"
            accessibilityLabel={t("assistant.secret.openForm")}
            onPress={() => {
              onSecureFormRequest?.(blocked);
              setBlocked(null);
            }}
          >
            <Text className="text-sm font-semibold text-primary">{t("assistant.secret.openForm")}</Text>
          </Button>
        </Box>
      ) : null}
      {dictation.state === "denied" || dictation.state === "error" ? (
        <HStack className="items-start gap-2">
          <Box className="min-w-0 flex-1">
            <Notice
              tone={dictation.state === "denied" ? "warn" : "err"}
              testID="assistant-dictation-notice"
              accessibilityRole="alert"
            >
              {dictation.state === "denied"
                ? t("assistant.dictation.denied")
                : t(`assistant.dictation.errors.${dictation.error ?? "failed"}`)}
            </Notice>
          </Box>
          <Button
            variant="tertiary"
            size="icon"
            className="h-11 w-11"
            accessibilityLabel={t("assistant.dictation.dismiss")}
            testID="assistant-dictation-dismiss"
            onPress={dictation.dismiss}
          >
            <X size={16} color={icons.muted} />
          </Button>
        </HStack>
      ) : null}
      {staged ? (
        <AttachmentChip
          state={staged.state}
          mime={staged.state === "ready" ? staged.info.mime : undefined}
          size={staged.state === "ready" ? staged.info.size : undefined}
          errorCode={staged.state === "error" ? staged.code : undefined}
          previewUri={staged.state === "ready" ? staged.previewUri : undefined}
          onRemove={() => setStaged(null)}
        />
      ) : null}
      <HStack
        testID="assistant-composer-box"
        className="focus-ring-host items-center gap-1 rounded-card border border-line-strong bg-surface p-1 web:focus-within:border-primary web:focus-within:outline web:focus-within:outline-2 web:focus-within:outline-primary"
      >
        {attach?.supported ? (
          <Button
            variant="tertiary"
            size="icon"
            className={ICON_BUTTON}
            accessibilityLabel={t("assistant.attach.button")}
            testID="assistant-attach"
            isDisabled={sending || budgetExhausted || dictationBusy}
            onPress={() => void pickAndUpload()}
          >
            <Paperclip size={18} color={icons.primary} />
          </Button>
        ) : null}
        {listening ? (
          <HStack
            testID="assistant-dictation-listening"
            className="h-11 min-w-0 flex-1 items-center gap-2 rounded-control bg-err-wash pl-3 pr-1"
          >
            <Box className="h-2 w-2 rounded-full bg-err" />
            <Text numberOfLines={1} className="min-w-0 flex-1 text-sm font-semibold text-err">
              {t("assistant.dictation.listening")}
            </Text>
            <HStack testID="assistant-dictation-level" className="h-5 items-center gap-0.5" importantForAccessibility="no-hide-descendants">
              {LEVEL_BARS.map((weight, i) => (
                <Box key={i} className={`w-1 rounded-full bg-err ${barHeight(dictation.level * weight)}`} />
              ))}
            </HStack>
            <Text className="text-xs tabular-nums text-err">
              {`${formatClock(dictation.elapsedMs)} / ${formatClock(DICTATION_MAX_MS)}`}
            </Text>
            <Button
              variant="tertiary"
              size="icon"
              className={ICON_BUTTON}
              accessibilityLabel={t("assistant.dictation.cancel")}
              testID="assistant-dictation-cancel"
              onPress={dictation.cancel}
            >
              <X size={16} color={icons.destructive} />
            </Button>
          </HStack>
        ) : (
          // The box carries the border and the focus colour: the field itself is borderless.
          <Input
            className={`h-11 min-w-0 flex-1 border-0 px-2 data-[focus=true]:web:outline-0 ${budgetExhausted || transcribing ? "bg-neutral-wash" : "bg-transparent"}`}
          >
            <InputField
              ref={inputRef as never}
              value={draft}
              onChangeText={(value: string) => {
                setDraft(value);
                setDictated(false);
              }}
              onSubmitEditing={submit}
              placeholder={
                budgetExhausted
                  ? t("assistant.budgetPlaceholder")
                  : attach?.supported
                    ? t("assistant.attach.placeholder")
                    : t("assistant.inputPlaceholder")
              }
              accessibilityLabel={t("assistant.inputLabel")}
              testID="assistant-input"
              returnKeyType="send"
              maxLength={MAX_CHARS}
              editable={!budgetExhausted && !transcribing}
              autoFocus
            />
          </Input>
        )}
        {dictation.supported ? (
          <Button
            variant={listening ? "dangerSolid" : "tertiary"}
            size="icon"
            className={ICON_BUTTON}
            accessibilityLabel={t(listening ? "assistant.dictation.stop" : "assistant.dictation.start")}
            testID="assistant-mic"
            isDisabled={transcribing || (!listening && (sending || budgetExhausted || staged?.state === "uploading"))}
            onPress={() => {
              if (listening) dictation.stop();
              else void dictation.start();
            }}
          >
            {transcribing ? (
              <Spinner size="small" />
            ) : listening ? (
              <Square size={14} color="#ffffff" fill="#ffffff" />
            ) : (
              <Mic size={18} color={icons.primary} />
            )}
          </Button>
        ) : null}
        <Button
          size="icon"
          className={ICON_BUTTON}
          onPress={submit}
          isDisabled={!canSend}
          accessibilityLabel={t("assistant.send")}
          testID="assistant-send"
        >
          <ArrowUp size={18} color="#ffffff" />
        </Button>
      </HStack>
      {transcribing ? (
        <HStack testID="assistant-dictation-transcribing" accessibilityLiveRegion="polite" className="items-center gap-1.5">
          <Spinner size="small" />
          <Text className="text-xs text-muted-ink">{t("assistant.dictation.transcribing")}</Text>
        </HStack>
      ) : null}
      {dictated && !dictationBusy ? (
        <Text testID="assistant-dictation-ready" accessibilityLiveRegion="polite" className="text-xs text-muted-ink">
          {t("assistant.dictation.ready")}
        </Text>
      ) : null}
      {listening ? (
        <Text testID="assistant-dictation-privacy" className="text-xs text-muted-ink">
          {t("assistant.dictation.privacy")}
        </Text>
      ) : null}
      <HStack className="items-center gap-1.5">
        <Lock size={12} color={icons.muted} />
        <Text className="text-xs text-muted-ink">{t("assistant.footNote")}</Text>
      </HStack>
    </VStack>
  );
}
