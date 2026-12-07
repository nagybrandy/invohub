// components/invoices/composer/ComposerViewSwitch.tsx
// The one view switch of the composer header: "PDF nézet" / "Táblázat". It
// changes only the presentation — the composer state is shared — and the
// choice is persisted by useComposerView.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions } from "react-native";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { LAYOUT } from "@/lib/theme/layout";
import { COMPOSER_VIEWS, type ComposerView } from "@/lib/companies/billing-settings";

export function ComposerViewSwitch({
  view,
  onChange,
}: {
  view: ComposerView;
  onChange: (view: ComposerView) => void;
}) {
  const { t } = useTranslation();
  const phone = useWindowDimensions().width <= LAYOUT.phoneMax;
  return (
    <SegmentedControl
      outlined
      fit
      value={view}
      onChange={(value) => onChange(value as ComposerView)}
      accessibilityLabel={t("composer.view.switchLabel")}
      options={COMPOSER_VIEWS.map((value) => ({
        value,
        label: phone && value === "pdf" ? t("composer.view.pdfShort") : t(`composer.view.${value}`),
        accessibilityLabel: t(`composer.view.${value}`),
        testID: `composer-view-${value}`,
      }))}
      testID="composer-view-switch"
    />
  );
}
