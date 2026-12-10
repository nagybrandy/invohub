// components/bank/StatementUploadCard.tsx
// Native fallback: statement upload is a web-app feature for now (the file picker lives in
// StatementUploadCard.web.tsx). Tell the person where to go instead of a dead button.
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { type } from "@/lib/ui/type";

export type StatementUploadCardProps = {
  uploading: boolean;
  onFile: (file: File) => void;
};

export function StatementUploadCard(_props: StatementUploadCardProps) {
  const { t } = useTranslation();
  return (
    <Card testID="statement-upload" className="gap-2 p-5">
      <Heading className={type.sectionTitle}>{t("bank.upload.title")}</Heading>
      <Text className={type.meta}>{t("bank.upload.nativeHint")}</Text>
      <Text className={type.meta}>{t("bank.upload.privacy")}</Text>
    </Card>
  );
}
