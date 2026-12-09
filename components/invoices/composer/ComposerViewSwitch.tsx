// components/invoices/composer/ComposerViewSwitch.tsx
// The one view switch of the composer header: "PDF nézet" / "Táblázat". It
// changes only the presentation — the composer state is shared — and the
// choice is persisted by useComposerView.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { COMPOSER_VIEWS, type ComposerView } from "@/lib/companies/billing-settings";

export function ComposerViewSwitch({
  view,
  onChange,
}: {
  view: ComposerView;
  onChange: (view: ComposerView) => void;
}) {
  const { t } = useTranslation();
  return (
    <SegmentedControl
      outlined
      value={view}
      onChange={(value) => onChange(value as ComposerView)}
      accessibilityLabel={t("composer.view.switchLabel")}
      options={COMPOSER_VIEWS.map((value) => ({
        value,
        label: t(`composer.view.${value}`),
        testID: `composer-view-${value}`,
      }))}
      testID="composer-view-switch"
    />
  );
}
