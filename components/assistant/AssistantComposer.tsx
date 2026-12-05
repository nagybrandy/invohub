// components/assistant/AssistantComposer.tsx
// Pinned under the transcript (Sheet footer): attach button, input, send, foot
// note. Enter sends. A message that looks like it carries a secret is NOT sent:
// it is cleared and the secure form is offered instead (secrets never go
// through the model; the server redacts the same patterns as a backstop).
import * as React from "react";
import { ArrowUp, Lock, Paperclip } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { AttachmentChip } from "@/components/assistant/AttachmentChip";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { AttachmentInfo } from "@/hooks/useAssistant";
import type { SecureFormKind } from "@/lib/assistant/cards";
import { guessSecureKind, looksLikeSecret } from "@/lib/assistant/secret-guard";
import { LOGO_MAX_BYTES } from "@/lib/companies/logo-validation";
import { useIconColors } from "@/lib/theme/icon-colors";

export type ComposerAttach = {
  /** False where no file picker exists (native today): the paperclip is hidden. */
  supported: boolean;
  pick: () => Promise<string | null>;
  upload: (base64: string) => Promise<AttachmentInfo>;
};

export type AssistantComposerProps = {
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
};

type Staged =
  | { state: "uploading"; previewUri?: string }
  | { state: "ready"; info: AttachmentInfo; previewUri?: string }
  | { state: "error"; code: string };

export function AssistantComposer({ onSend, sending, budgetExhausted = false, attach, onSecureFormRequest, seedText }: AssistantComposerProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const [draft, setDraft] = React.useState("");
  const [staged, setStaged] = React.useState<Staged | null>(null);
  const [blocked, setBlocked] = React.useState<SecureFormKind | null>(null);

  React.useEffect(() => {
    if (!seedText) return;
    setDraft(seedText);
    if (looksLikeSecret(seedText)) setBlocked(guessSecureKind(seedText));
  }, [seedText]);

  const ready = staged?.state === "ready" ? staged.info : undefined;
  const canSend = !sending && !budgetExhausted && staged?.state !== "uploading" && (draft.trim() !== "" || !!ready);

  function submit() {
    if (!canSend) return;
    const value = draft.trim();
    if (looksLikeSecret(value)) {
      setBlocked(guessSecureKind(value));
      setDraft("");
      return;
    }
    setBlocked(null);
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
    <VStack className="gap-2 border-t border-line bg-surface px-4 pb-3 pt-3 phone:px-3 phone:pt-2.5">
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
      <HStack className="items-center gap-2">
        {attach?.supported ? (
          <Button
            variant="secondary"
            size="icon"
            className="h-11 w-11"
            accessibilityLabel={t("assistant.attach.button")}
            testID="assistant-attach"
            isDisabled={sending || budgetExhausted}
            onPress={() => void pickAndUpload()}
          >
            <Paperclip size={18} color={icons.primary} />
          </Button>
        ) : null}
        <Input className={`h-11 min-w-0 flex-1 ${budgetExhausted ? "bg-neutral-wash" : ""}`}>
          <InputField
            value={draft}
            onChangeText={setDraft}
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
            maxLength={4000}
            editable={!budgetExhausted}
            // Web Sheet focuses the element marked data-autofocus when it opens.
            {...({ dataSet: { autofocus: "" } } as Record<string, unknown>)}
            autoFocus
          />
        </Input>
        <Button
          size="icon"
          className="h-11 w-11"
          onPress={submit}
          isDisabled={!canSend}
          accessibilityLabel={t("assistant.send")}
          testID="assistant-send"
        >
          <ArrowUp size={18} color="#ffffff" />
        </Button>
      </HStack>
      <HStack className="items-center gap-1.5">
        <Lock size={12} color={icons.muted} />
        <Text className="text-xs text-muted-ink">{t("assistant.footNote")}</Text>
      </HStack>
    </VStack>
  );
}
