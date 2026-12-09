// components/bank/StatementUploadCard.web.tsx
// Web: a real file input behind a button (keyboard + screen-reader reachable) and a drop zone.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react-native";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";
import type { StatementUploadCardProps } from "@/components/bank/StatementUploadCard";

export function StatementUploadCard({ uploading, onFile }: StatementUploadCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = React.useState(false);

  return (
    <Card testID="statement-upload" className="gap-3 p-5">
      <Heading className={type.sectionTitle}>{t("bank.upload.title")}</Heading>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file && !uploading) onFile(file);
        }}
        className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 ${dragging ? "border-primary bg-primary/10" : "border-line-strong"}`}
      >
        <Upload size={22} color={icons.muted} />
        <Text className={type.body}>{uploading ? t("bank.upload.parsing") : t("bank.upload.drop")}</Text>
        <Text className={type.meta}>{t("bank.upload.formats")}</Text>
        <Button testID="upload-choose" variant="secondary" disabled={uploading} onPress={() => inputRef.current?.click()}>
          <ButtonText>{t("bank.upload.choose")}</ButtonText>
        </Button>
        <input
          ref={inputRef}
          data-testid="bank-file"
          type="file"
          accept=".xml,.csv,text/csv,text/xml,application/xml"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onFile(file);
          }}
        />
      </div>
      <Text className={type.meta}>{t("bank.upload.privacy")}</Text>
    </Card>
  );
}
