// components/invoices/PostIssuePartnerNotice.tsx
// Post-issue feedback for the automatic partner saving (board
// `PartnerAutosave`): a toast for created/updated, plus an inline note for a
// newly created partner. The one-shot notice is handed over by the composer
// (lib/invoices/partner-autosave-notice.ts); nothing renders without one.
import * as React from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { PartnerAutoSaveNote } from "@/components/invoices/PartnerAutoSaveNote";
import { Toast, ToastDescription, ToastTitle, useToast } from "@/components/ui/toast";
import { routes } from "@/lib/navigation";
import {
  takePartnerAutoSaveNotice,
  type PartnerAutoSaveNotice,
} from "@/lib/invoices/partner-autosave-notice";

type TFn = (key: string, options?: Record<string, unknown>) => string;

function toastCopy(notice: PartnerAutoSaveNotice, t: TFn): { title: string; body: string } {
  if (notice.kind === "created") {
    return {
      title: t("invoices.partnerAutoSave.createdTitle", { name: notice.name }),
      body: notice.private ? t("invoices.partnerAutoSave.createdPrivateBody") : t("invoices.partnerAutoSave.createdBody"),
    };
  }
  const body = notice.changed.includes("address")
    ? t("invoices.partnerAutoSave.updatedAddress", { address: notice.address })
    : t("invoices.partnerAutoSave.updatedName", { name: notice.name });
  return { title: t("invoices.partnerAutoSave.updatedTitle", { name: notice.name }), body };
}

export function PostIssuePartnerNotice({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  // Taken once per mount; a re-render must not consume or re-show it.
  const [notice] = React.useState(() => takePartnerAutoSaveNotice(invoiceId));
  const openPartner = React.useCallback(() => {
    if (notice) router.push(routes.clientEdit(notice.clientId));
  }, [notice]);

  React.useEffect(() => {
    if (!notice) return;
    const { title, body } = toastCopy(notice, t as TFn);
    toast.show({
      placement: "bottom",
      duration: 6000,
      render: ({ id }: { id: string }) => (
        <Toast nativeID={`toast-${id}`} action="success" variant="solid">
          <ToastTitle>{title}</ToastTitle>
          <ToastDescription>{body}</ToastDescription>
        </Toast>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!notice || notice.kind !== "created") return null;
  return (
    <PartnerAutoSaveNote
      testID="invoice-partner-autosave-note"
      text={t("invoices.partnerAutoSave.inlineNote", { name: notice.name })}
      actionLabel={t("invoices.partnerAutoSave.open")}
      actionAccessibilityLabel={t("invoices.partnerAutoSave.openPartner")}
      onAction={openPartner}
    />
  );
}
