// components/settings/DataExportSection.tsx
// "Adataim letöltése": downloads the personal data export
// (GET /api/account/export, a JSON file). Same pattern as the tax-audit
// export card: authenticated fetch + blob, saved through saveDownload, which
// only exists on web (native shows a note instead).
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { saveDownload } from "@/components/settings/save-download";
import { getAuthBaseUrl } from "@/lib/auth-url";
import { type } from "@/lib/ui/type";

const DEFAULT_FILENAME = "invohub-export.json";

function filenameFrom(disposition: string | null): string {
  const match = disposition ? /filename="([^"]+)"/.exec(disposition) : null;
  return match?.[1] ?? DEFAULT_FILENAME;
}

export function DataExportSection() {
  const { t } = useTranslation();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function handleDownload() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`${getAuthBaseUrl()}/api/account/export`, { credentials: "include" });
      if (!response.ok) {
        setError(response.status === 429 ? "rateLimited" : "exportFailed");
        return;
      }
      const blob = await response.blob();
      if (saveDownload(filenameFrom(response.headers.get("Content-Disposition")), blob)) {
        setNotice(t("settingsPages.data.done"));
      } else {
        setNotice(t("settingsPages.data.webOnly"));
      }
    } catch {
      setError("exportFailed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Box className="gap-3" testID="data-export">
      <Box className="flex-row">
        <Button
          testID="data-export-download"
          variant="primary"
          onPress={() => void handleDownload()}
          disabled={loading}
          accessibilityLabel={t("settingsPages.data.download")}
        >
          {loading ? <ButtonSpinner /> : <ButtonText>{t("settingsPages.data.download")}</ButtonText>}
        </Button>
      </Box>
      {loading ? <Text className={type.meta}>{t("settingsPages.data.preparing")}</Text> : null}
      {error ? (
        <Text testID="data-export-error" accessibilityRole="alert" className="text-sm text-err">
          {t(`settingsPages.data.errors.${error}`)}
        </Text>
      ) : null}
      {notice ? <Text className={type.meta}>{notice}</Text> : null}
    </Box>
  );
}
