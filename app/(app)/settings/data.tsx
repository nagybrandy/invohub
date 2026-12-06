// app/(app)/settings/data.tsx
// Adataim: self-serve export of everything stored about the account (GDPR
// right of access / portability). Account deletion is NOT here yet: it needs
// the retention rules signed off first.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { DataExportSection } from "@/components/settings/DataExportSection";
import { SettingsPage, SettingsSection, SettingsSheet } from "@/components/settings/SettingsSheet";
import { settingsItemKeys } from "@/lib/settings-navigation";

export default function DataSettingsScreen() {
  const { t } = useTranslation();
  const keys = settingsItemKeys("data");

  return (
    <SettingsPage title={t(keys.title)} lead={t(keys.lead)} testID="settings-data">
      <SettingsSheet>
        <SettingsSection title={t("settingsPages.data.exportTitle")} hint={t("settingsPages.data.exportHint")}>
          <DataExportSection />
        </SettingsSection>
      </SettingsSheet>
    </SettingsPage>
  );
}
