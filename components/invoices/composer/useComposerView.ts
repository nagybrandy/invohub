// components/invoices/composer/useComposerView.ts
// Which body the invoice composer shows: the PDF view or the table view. One
// persisted value per user: `company.defaultComposerView` — the header switch
// writes it and Settings → Számlázási beállítások shows and edits the same
// field (spec 2026-12-05 §5). New users (no stored value) get the PDF view.
// The switch is applied locally at once and saved in the background; a failed
// save keeps the local choice for the session and is retried on the next
// switch (it never blocks editing). No localStorage / AsyncStorage copy.
import * as React from "react";
import { resolveComposerView } from "@/components/invoices/composer/composer-view";
import type { ComposerView } from "@/lib/companies/billing-settings";

type CompanyLike = { name: string; defaultComposerView?: string } | null;

export function useComposerView({
  company,
  loading,
  save,
}: {
  company: CompanyLike;
  loading: boolean;
  save: (input: { name: string; defaultComposerView: ComposerView }) => Promise<unknown>;
}) {
  // null = follow the stored value; set once the user picks a view themselves.
  const [chosen, setChosen] = React.useState<ComposerView | null>(null);
  const view = chosen ?? resolveComposerView(company?.defaultComposerView);

  const setView = React.useCallback(
    (next: ComposerView) => {
      setChosen(next);
      if (!company) return;
      void save({ name: company.name, defaultComposerView: next }).catch(() => {
        /* keep the local choice; the next switch retries */
      });
    },
    [company, save]
  );

  return { view, setView, ready: !loading };
}
