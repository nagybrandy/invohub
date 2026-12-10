// components/settings/CompanyLogoField.tsx
// Minimal upload block for the invoice logo (existing primitives only; a design
// pass will refine the look): preview, upload / replace, remove.
import * as React from "react";
import { Image, Platform } from "react-native";
import { SvgXml } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/layout/FormField";
import { useCompanyLogo } from "@/hooks/useCompanyLogo";
import type { StoredLogo } from "@/lib/companies/logo-service";
import { logoPickerSupported, pickLogoFile } from "@/lib/companies/pick-logo";
import { type } from "@/lib/ui/type";

function svgXml(dataUri: string): string {
  const base64 = dataUri.slice(dataUri.indexOf(",") + 1);
  return decodeURIComponent(escape(atob(base64)));
}

function LogoPreview({ logo }: { logo: StoredLogo }) {
  const { t } = useTranslation();
  const native = Platform.OS !== "web";
  return (
    <Box testID="logo-preview" className="h-20 w-48 items-start justify-center">
      {logo.mime === "image/svg+xml" && native ? (
        <SvgXml xml={svgXml(logo.dataUri)} width="100%" height="100%" />
      ) : (
        <Image
          source={{ uri: logo.dataUri }}
          resizeMode="contain"
          accessibilityLabel={t("settings.pdfScreen.logoAlt")}
          className="h-full w-full"
        />
      )}
    </Box>
  );
}

export function CompanyLogoField({
  onChange,
  onUploaded,
  pickFile = pickLogoFile,
  pickerSupported = logoPickerSupported,
}: {
  onChange?: (logo: StoredLogo | null) => void;
  /** Called after a successful upload / replace. */
  onUploaded?: () => void;
  pickFile?: () => Promise<string | null>;
  pickerSupported?: boolean;
}) {
  const { t } = useTranslation();
  const { logo, loading, busy, error, upload, remove } = useCompanyLogo();

  React.useEffect(() => {
    if (!loading) onChange?.(logo);
  }, [logo, loading, onChange]);

  async function handleUpload() {
    const base64 = await pickFile();
    if (!base64) return;
    if (await upload(base64)) onUploaded?.();
  }

  return (
    <FormField label={t("settings.pdfScreen.logoPreviewLabel")} hint={t("settings.pdfScreen.logoOwnHint")}>
      <Box className="gap-2 rounded-card border border-line bg-surface p-3">
        {logo ? (
          <Box testID="logo-header" className="gap-2">
            <Text className={type.meta}>{t("settings.pdfScreen.logoHeaderCaption")}</Text>
            <Box className="rounded-md border border-line bg-neutral-wash p-2">
              <LogoPreview logo={logo} />
            </Box>
          </Box>
        ) : null}
        {logo?.mime === "image/svg+xml" ? (
          <Text testID="logo-svg-note" className={type.meta}>
            {t("settings.pdfScreen.logoSvgNote")}
          </Text>
        ) : null}
        <Box className="flex-row flex-wrap gap-2">
          {pickerSupported ? (
            <Button testID="logo-upload" variant="secondary" size="form" disabled={busy} onPress={() => void handleUpload()}>
              <ButtonText>
                {busy
                  ? t("settings.pdfScreen.logoUploading")
                  : t(logo ? "settings.pdfScreen.logoReplace" : "settings.pdfScreen.logoUpload")}
              </ButtonText>
            </Button>
          ) : (
            <Text testID="logo-native-hint" className={type.meta}>
              {t("settings.pdfScreen.logoNativeHint")}
            </Text>
          )}
          {logo ? (
            <Button testID="logo-remove" variant="secondary" size="form" disabled={busy} onPress={() => void remove()}>
              <ButtonText>{t("settings.pdfScreen.logoRemove")}</ButtonText>
            </Button>
          ) : null}
        </Box>
        {error ? (
          <Box testID="logo-error" accessibilityRole="alert" className="rounded-md bg-err-wash p-2.5">
            <Text className="text-[13px] text-err">{t(`settings.pdfScreen.logoErrors.${error}`)}</Text>
          </Box>
        ) : null}
      </Box>
    </FormField>
  );
}
