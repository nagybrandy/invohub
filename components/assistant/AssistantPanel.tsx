// components/assistant/AssistantPanel.tsx
// The transcript: bubbles, tool trail, cards, thinking row, errors. It scrolls
// to the newest content. The composer (passed in by the dialog) sits right under the latest
// message, inside the scrolling content, not pinned to the bottom of the panel (owner request
// 2026-12-09); empty, it sits under the welcome block. Only assistant output is a live region;
// errors are role="alert".
import * as React from "react";
import { router } from "expo-router";
import { AlertTriangle, Check } from "lucide-react-native";
import { AiMark } from "@/components/brand/AiMark";
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { MessageBubble } from "@/components/assistant/MessageBubble";
import { InvoiceCard } from "@/components/assistant/cards/InvoiceCard";
import { InvoiceListCard } from "@/components/assistant/cards/InvoiceListCard";
import { UnpaidSummaryCard } from "@/components/assistant/cards/UnpaidSummaryCard";
import { SourceCard } from "@/components/assistant/SourceCard";
import { ThinkingRow } from "@/components/assistant/ThinkingRow";
import { ChoiceCard } from "@/components/assistant/cards/ChoiceCard";
import { ConfirmCard } from "@/components/assistant/cards/ConfirmCard";
import { PartnerFormCard } from "@/components/assistant/cards/PartnerFormCard";
import { ReceiptFormCard } from "@/components/assistant/cards/ReceiptFormCard";
import { useKeptState } from "@/components/assistant/KeptState";
import { InvoiceFormCard } from "@/components/assistant/cards/InvoiceFormCard";
import { InvoiceDraftCard } from "@/components/assistant/cards/InvoiceDraftCard";
import { LinkCard } from "@/components/assistant/cards/LinkCard";
import { LookPreviewCard } from "@/components/assistant/cards/LookPreviewCard";
import { SecureFormCard } from "@/components/assistant/cards/SecureFormCard";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { useAssistant } from "@/hooks/useAssistant";
import type { AssistantCard, ChoiceOption, InvoiceFormValues, PartnerFormValues, ReceiptFormValues, SecureFormKind } from "@/lib/assistant/cards";
import { openLookPreview } from "@/lib/assistant/open-look-preview";
import type { SecureResult } from "@/lib/assistant/secure-update";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";

export const ASSISTANT_SUGGESTION_KEYS = ["unpaid", "overdue", "latest"] as const;

/** Confirm-level tools are represented by their card; the trail only lists what was looked at or drafted. */
const TRAIL_TOOLS = new Set([
  "list_invoices",
  "unpaid_summary",
  "find_partner",
  "lookup_company",
  "find_product",
  "get_invoice",
  "create_invoice_draft",
  "update_invoice_draft",
  "get_invoice_look",
  "preview_invoice_look",
  "get_billing_defaults",
  "get_company_settings",
  "get_reminders",
]);

export type AssistantApi = ReturnType<typeof useAssistant>;

export type AssistantPanelProps = {
  assistant: AssistantApi;
  /** Called after navigating away (e.g. to a draft or Settings), so the surrounding sheet can close. */
  onNavigate?: () => void;
  /** PNG/JPEG attachments the user picked, by id (local only), for previews. */
  logoUris?: Record<string, string>;
  /** The composer, rendered right under the latest message. */
  composer?: React.ReactNode;
};

export function AssistantPanel({ assistant, onNavigate, logoUris, composer }: AssistantPanelProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const { messages, sending, error, send, retry, actions, confirm, cancel, forms = {}, submitForm } = assistant;
  const scrollRef = React.useRef<ScrollView>(null);
  // Kept across a dock toggle, per chat (card keys are positions, so they repeat between chats).
  const chat = assistant.conversationId ?? "new";
  const [chosen, setChosen] = useKeptState<Record<string, string>>(`chat:${chat}:chosen`, {});

  const scrollToEnd = React.useCallback(() => scrollRef.current?.scrollToEnd?.({ animated: true }), []);

  // Where the transcript and each message sit inside the scroll content (onLayout).
  const transcriptY = React.useRef(0);
  const messageY = React.useRef<Record<number, number>>({});
  const pendingReveal = React.useRef<number | null>(null);
  // Brings a message's top into view (a form opens at its fields, not at its buttons).
  const revealMessage = React.useCallback((index: number) => {
    const y = messageY.current[index];
    if (y === undefined) {
      pendingReveal.current = index;
      return;
    }
    pendingReveal.current = null;
    scrollRef.current?.scrollTo?.({ y: Math.max(0, transcriptY.current + y - 8), animated: true });
  }, []);

  function openDraft(id: string) {
    router.push(routes.invoiceEdit(id));
    onNavigate?.();
  }

  function openRoute(route: string) {
    router.push(route as never);
    onNavigate?.();
  }

  // A choice is sent as a normal user message carrying the server-resolved id
  // (re-verified against the account by the tool); the bubble shows the label only.
  function choose(cardKey: string, kind: "partner" | "product", option: ChoiceOption) {
    if (sending) return;
    setChosen((prev) => ({ ...prev, [cardKey]: option.id }));
    void send(t(`assistant.choice.${kind}Message`, { name: option.label, id: option.id }), {
      display: t(`assistant.choice.${kind}Chosen`, { name: option.label }),
    });
  }

  // Only the outcome goes back to the model: never a value.
  function secureResult(kind: SecureFormKind, result: SecureResult) {
    void send(`[secure update] kind=${kind} result=${result}`, { display: t(`assistant.secure.result.${result}`) });
  }

  // A form is answered once a later message carries its submission; only the LATEST
  // unanswered form (last message of the chat) is editable, older ones collapse.
  const submissions = new Map<string, InvoiceFormValues | PartnerFormValues | ReceiptFormValues>();
  for (const m of messages) if (m.formSubmit) submissions.set(m.formSubmit.formId, m.formSubmit.values);

  const lastIndex = messages.length - 1;
  const latestHasLiveForm = (messages[lastIndex]?.cards ?? []).some((c) => c.type === "form" && !submissions.has(c.formId));

  // Follow the transcript only when a message arrives or the thinking row changes.
  // Content growing inside a message (a form's error lines) must not drag the view
  // to the bottom: it would hide the errors and undo the focus on the first field.
  const followKey = React.useRef("");
  function onContentSizeChange() {
    const key = `${messages.length}:${sending ? 1 : 0}`;
    if (key === followKey.current) return;
    followKey.current = key;
    if (latestHasLiveForm && !sending) revealMessage(lastIndex);
    else scrollToEnd();
  }

  function renderCard(card: AssistantCard, key: string, isLatest: boolean, messageIndex: number) {
    switch (card.type) {
      case "form": {
        const answered = submissions.has(card.formId);
        const state = forms[card.formId];
        if (card.kind === "partner") {
          return (
            <PartnerFormCard
              key={`form-${card.formId}`}
              keepPrefix={`chat:${chat}:form:${card.formId}`}
              card={card}
              mode={answered ? "answered" : isLatest ? "live" : "superseded"}
              submittedValues={submissions.get(card.formId) as PartnerFormValues | undefined}
              busy={state?.status === "busy"}
              serverErrors={state?.errors ?? (state?.code ? [{ path: "", code: "rejected" }] : null)}
              onSubmit={(values) => void submitForm?.(card, values)}
              onInvalid={() => revealMessage(messageIndex)}
            />
          );
        }
        if (card.kind === "receipt") {
          return (
            <ReceiptFormCard
              key={`form-${card.formId}`}
              keepPrefix={`chat:${chat}:form:${card.formId}`}
              card={card}
              mode={answered ? "answered" : isLatest ? "live" : "superseded"}
              submittedValues={submissions.get(card.formId) as ReceiptFormValues | undefined}
              busy={state?.status === "busy"}
              serverErrors={state?.errors ?? (state?.code ? [{ path: "", code: "rejected" }] : null)}
              onSubmit={(values) => void submitForm?.(card, values)}
              onInvalid={() => revealMessage(messageIndex)}
            />
          );
        }
        return (
          <InvoiceFormCard
            // By formId: another chat's form at the same position must not reuse this one's edits.
            key={`form-${card.formId}`}
            keepPrefix={`chat:${chat}:form:${card.formId}`}
            card={card}
            mode={answered ? "answered" : isLatest ? "live" : "superseded"}
            submittedValues={submissions.get(card.formId) as InvoiceFormValues | undefined}
            busy={state?.status === "busy"}
            serverErrors={state?.errors ?? (state?.code ? [{ path: "", code: "rejected" }] : null)}
            onSubmit={(values) => void submitForm?.(card, values)}
            onInvalid={() => revealMessage(messageIndex)}
            onOpenSettings={() => openRoute(routes.settingsBilling as string)}
          />
        );
      }
      case "draft":
        return <InvoiceDraftCard key={key} card={card} onOpen={openDraft} />;
      case "confirm": {
        const state = actions[card.pendingId];
        return (
          <ConfirmCard
            key={key}
            card={card}
            status={state?.status ?? "idle"}
            result={state?.result}
            errorCode={state?.code}
            onConfirm={(id) => void confirm(id)}
            onCancel={(id) => void cancel(id)}
          />
        );
      }
      case "lookPreview":
        return <LookPreviewCard key={key} card={card} logoUris={logoUris} onFullPreview={openLookPreview} />;
      case "secureForm":
        return <SecureFormCard key={key} kind={card.kind} onResult={secureResult} />;
      case "link":
        return <LinkCard key={key} card={card} onOpen={openRoute} />;
      case "invoiceList":
        return (
          <InvoiceListCard
            key={key}
            card={card}
            onOpenInvoice={(id, draft) => openRoute((draft ? routes.invoiceEdit(id) : routes.invoiceDetail(id)) as string)}
            onOpenList={() => openRoute(routes.invoices as string)}
          />
        );
      case "unpaidSummary":
        return <UnpaidSummaryCard key={key} card={card} />;
      case "invoice":
        return (
          <InvoiceCard
            key={key}
            card={card}
            onOpen={(id, draft) => openRoute((draft ? routes.invoiceEdit(id) : routes.invoiceDetail(id)) as string)}
          />
        );
      default:
        // Only the latest choice is still answerable; older ones are history.
        return (
          <ChoiceCard
            key={key}
            kind={card.kind}
            options={card.options}
            chosenId={chosen[key]}
            disabled={sending || !isLatest}
            onChoose={(option) => choose(key, card.kind, option)}
          />
        );
    }
  }

  const empty = messages.length === 0 && !sending;
  const warnTone = error === "rate_limited" || error === "token_budget" || error === "planQuotaReached" || error === "conversation_gone";
  const canRetry = error === "generic";

  return (
    <ScrollView
      ref={scrollRef}
      testID="assistant-scroll"
      className="min-h-0 flex-1"
      keyboardShouldPersistTaps="handled"
      onContentSizeChange={onContentSizeChange}
      // Empty, the welcome block sits in the middle of the dialog instead of leaving a void above the composer.
      contentContainerClassName={`gap-3 px-[18px] py-4 phone:px-3.5 phone:py-3 ${empty ? "flex-grow justify-center" : ""}`}
    >
      <VStack className="gap-3" testID="assistant-transcript" onLayout={(e) => { transcriptY.current = e.nativeEvent.layout.y; }}>
        {empty ? (
          <VStack className="items-center gap-3 py-6" testID="assistant-panel-body">
            <AiMark size={32} testID="assistant-empty-mark" />
            <Heading className="text-center font-heading text-lg font-bold text-ink">{t("assistant.empty.title")}</Heading>
            <Text className="max-w-[420px] text-center text-[13px] leading-[1.5] text-muted-ink">{t("assistant.readOnlyNote")}</Text>
            {/* Suggestion chips: each sends its question. */}
            <HStack className="mt-1 flex-wrap justify-center gap-2">
              {ASSISTANT_SUGGESTION_KEYS.map((key) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  testID={`assistant-suggestion-${key}`}
                  onPress={() => void send(t(`assistant.suggestions.${key}`))}
                  className="min-h-[44px] justify-center rounded-full border border-line-strong bg-surface px-4 data-[hover=true]:border-primary data-[hover=true]:bg-primary-wash web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary"
                >
                  <Text className="text-[13px] font-medium text-ink">{t(`assistant.suggestions.${key}`)}</Text>
                </Pressable>
              ))}
            </HStack>
          </VStack>
        ) : null}

        {messages.map((m, i) => {
          const trail = [...new Set((m.toolsUsed ?? []).filter((tool) => TRAIL_TOOLS.has(tool)))];
          return (
            <VStack
              key={i}
              className="gap-2"
              testID={`assistant-message-${i}`}
              onLayout={(e) => {
                messageY.current[i] = e.nativeEvent.layout.y;
                if (pendingReveal.current === i) revealMessage(i);
              }}
            >
              {m.content.trim() !== "" || m.attachment || m.notice || m.formSubmit ? (
                <MessageBubble
                  role={m.role}
                  // A fixed server notice (no FAQ match / FAQ unavailable) replaces model text.
                  text={
                    m.formSubmit
                      ? t("assistant.form.submitted")
                      : m.notice === "formDraftCreated"
                        ? t("assistant.form.draftCreated")
                        : m.notice === "formPartnerReady"
                          ? t("assistant.form.partnerReady")
                          : m.notice === "formReceiptReady"
                            ? t("assistant.form.receiptReady")
                            : m.notice === "formPartnerExists"
                            ? t("assistant.form.partnerExists", { name: m.noticeName ?? "" })
                            : m.notice
                          ? t(`assistant.faq.${m.notice}`)
                          : m.content
                  }
                  attachment={m.attachment}
                  previewUri={m.attachment ? logoUris?.[m.attachment.id] : undefined}
                />
              ) : null}
              {trail.length > 0 ? (
                <HStack testID="assistant-trail" accessibilityLiveRegion="polite" className="items-center gap-1.5 pl-1">
                  <Check size={12} color={icons.muted} />
                  <Text className="min-w-0 flex-1 text-xs text-muted-ink">
                    {t("assistant.trail.lead")} {trail.map((tool) => t(`assistant.trail.tools.${tool}`)).join(", ")}
                  </Text>
                </HStack>
              ) : null}
              {m.sources?.length || m.disclaimer ? <SourceCard sources={m.sources ?? []} disclaimer={m.disclaimer} /> : null}
              {(m.cards ?? []).map((card, c) => (
                <Box key={`${i}-${c}`} className="self-stretch">
                  {renderCard(card, `${i}-${c}`, i === messages.length - 1, i)}
                </Box>
              ))}
            </VStack>
          );
        })}

        {sending ? <ThinkingRow /> : null}

        {error ? (
          <VStack
            testID="assistant-error"
            accessibilityRole="alert"
            className={`gap-2 self-stretch rounded-[10px] px-3 py-2.5 ${warnTone ? "bg-warn-wash" : "bg-err-wash"}`}
          >
            <HStack className="items-start gap-2">
              <AlertTriangle size={14} color={warnTone ? icons.warn : icons.destructive} />
              <Text className={`min-w-0 flex-1 text-[13px] ${warnTone ? "text-warn" : "text-err"}`}>
                {error === "conversation_gone"
                  ? t("assistant.chats.deletedElsewhere")
                  : t(`assistant.errors.${error}`, { defaultValue: t("assistant.errors.generic") })}
              </Text>
            </HStack>
            {canRetry ? (
              <Button
                variant="secondary"
                size="sm"
                className="self-start phone:h-10"
                accessibilityLabel={t("assistant.retry")}
                testID="assistant-retry"
                onPress={() => void retry()}
              >
                <ButtonText>{t("assistant.retry")}</ButtonText>
              </Button>
            ) : null}
          </VStack>
        ) : null}
        {composer}
      </VStack>
    </ScrollView>
  );
}
