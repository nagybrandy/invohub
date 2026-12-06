// components/recurring/MakeRecurringSheet.tsx
// "Ismétlődővé teszem" from the invoice list / detail: the create sheet for one
// source invoice. On success it opens the recurring list, where the new schedule shows.
import { useRouter } from "expo-router";
import { RecurringSheet, type RecurringSheetValues } from "@/components/recurring/RecurringSheet";
import { createRecurringTemplate } from "@/hooks/useRecurringInvoices";
import { routes } from "@/lib/navigation";
import type { Invoice } from "@/lib/invoices/types";

export function MakeRecurringSheet({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const router = useRouter();
  const submit = async (values: RecurringSheetValues) => {
    if (!invoice) return;
    await createRecurringTemplate({
      sourceInvoiceId: invoice.id,
      frequency: values.frequency,
      startDate: values.startDate,
      endDate: values.endDate,
      maxOccurrences: values.maxOccurrences,
    });
    onClose();
    router.push(routes.recurringInvoices);
  };
  return (
    <RecurringSheet
      open={invoice !== null}
      onClose={onClose}
      source={invoice ? { id: invoice.id, clientName: invoice.clientName, issueDate: invoice.issueDate } : null}
      onSubmit={submit}
    />
  );
}
