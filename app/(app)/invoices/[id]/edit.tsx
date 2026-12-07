// app/(app)/invoices/[id]/edit.tsx
// Edit an existing invoice using the SAME composer as creation (E1,
// docs/design/app-ux-spec-2026-09-14.md §2.7) — the two screens can never
// offer different fields again. A finalized (non-draft) invoice still gets
// the existing read-only branch, unchanged (spec: "ez már ma helyesen
// működik, ne rontsuk el").
import * as React from "react";
import { ActivityIndicator } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { InvoiceComposer } from "@/components/invoices/composer/InvoiceComposer";
import { apiFetch } from "@/lib/api/client";
import type { Invoice } from "@/lib/invoices/types";
import { routes } from "@/lib/navigation";
import { useRouteParam } from "@/lib/routing/route-param";

export default function EditInvoiceScreen() {
  const id = useRouteParam("id");
  const focus = useRouteParam("focus");
  const [invoice, setInvoice] = React.useState<Invoice | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const { t } = useTranslation();

  React.useEffect(() => {
    if (!id) return;
    void apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}`)
      .then((data) => setInvoice(data.invoice))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [id]);

  if (failed && !invoice) {
    return (
      <Box className="flex-1 items-center justify-center gap-3 bg-canvas px-6" testID="invoice-edit-load-error">
        <Text className="text-center text-sm text-ink">{t("invoices.detail.loadFailed")}</Text>
        <Button variant="secondary" size="form" onPress={() => router.push(routes.invoices)} testID="invoice-edit-back">
          <ButtonText>{t("invoices.breadcrumbs.invoices")}</ButtonText>
        </Button>
      </Box>
    );
  }

  if (loading || !invoice) {
    return (
      <Box className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator />
      </Box>
    );
  }

  return <InvoiceComposer mode="edit" invoice={invoice} initialFocusField={focus ?? undefined} />;
}
