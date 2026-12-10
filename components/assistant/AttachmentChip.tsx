// components/assistant/AttachmentChip.tsx
// The staged logo file above the composer input (and, read-only, in the sent
// user bubble). Shows type and size only: the file name never reaches the
// model and the bytes are never inlined (an SVG shows a file icon).
import { AlertTriangle, File as FileIcon, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Image } from "react-native";
import { Box } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useIconColors } from "@/lib/theme/icon-colors";

export type AttachmentChipProps = {
  state: "uploading" | "ready" | "error";
  mime?: string;
  size?: number;
  /** Logo error code (tooLarge, unsupportedType, unsafeSvg, ...). */
  errorCode?: string;
  /** PNG/JPEG preview source (data URI built from the user's own file, local only). */
  previewUri?: string;
  /** Omit for the read-only variant inside a sent bubble. */
  onRemove?: () => void;
};

const KIND: Record<string, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/svg+xml": "SVG" };

export function AttachmentChip({ state, mime, size, errorCode, previewUri, onRemove }: AttachmentChipProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const error = state === "error";
  const meta = error
    ? t(`settings.pdfScreen.logoErrors.${errorCode ?? "failed"}`, { defaultValue: t("settings.pdfScreen.logoErrors.failed") })
    : state === "uploading"
      ? t("settings.pdfScreen.logoUploading")
      : `${KIND[mime ?? ""] ?? ""} · ${Math.max(1, Math.round((size ?? 0) / 1024))} KB`;

  return (
    <Box
      testID="assistant-attachment-chip"
      accessibilityRole={error ? "alert" : undefined}
      className={`flex-row items-center gap-2.5 rounded-[10px] border py-1.5 pl-1.5 ${onRemove ? "pr-1" : "pr-3"} ${
        error ? "border-err-line bg-err-wash" : "border-primary-line bg-wash2"
      }`}
    >
      <Box className="h-9 w-9 items-center justify-center overflow-hidden rounded-[6px] bg-surface">
        {error ? (
          <AlertTriangle size={18} color={icons.destructive} />
        ) : previewUri && mime !== "image/svg+xml" ? (
          <Image source={{ uri: previewUri }} resizeMode="contain" accessibilityLabel="" className="h-full w-full" />
        ) : (
          <FileIcon size={18} color={icons.muted} />
        )}
      </Box>
      <Box className="min-w-0 flex-1 gap-0.5">
        <Text numberOfLines={1} className="text-[13px] font-semibold text-ink">
          {t("assistant.attach.fileLabel")}
        </Text>
        <Text className={`text-xs ${error ? "text-err" : "text-muted-ink"}`}>{meta}</Text>
        {state === "uploading" ? (
          <Box className="h-1 w-full overflow-hidden rounded-full bg-line">
            <Box className="h-1 w-1/2 rounded-full bg-primary" />
          </Box>
        ) : null}
      </Box>
      {onRemove ? (
        <Button
          variant="tertiary"
          size="icon"
          className="h-9 w-9 phone:h-11 phone:w-11"
          accessibilityLabel={t("assistant.attach.remove")}
          testID="assistant-attachment-remove"
          onPress={onRemove}
        >
          <X size={16} color={icons.muted} />
        </Button>
      ) : null}
    </Box>
  );
}
