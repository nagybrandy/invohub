// components/bank/ImportFeedback.tsx
// The result of an upload: the parse summary (new / duplicate / skipped), or the error
// state. Nothing is stored on any error, and the copy says so.
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check } from "lucide-react-native";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { BankImportResult } from "@/lib/bank/client-types";
import { allDuplicate, importErrorKind } from "@/lib/bank/ui";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type ImportFeedbackProps = {
  result: BankImportResult | null;
  /** The API error code of a failed upload (or any other string for a generic failure). */
  error: string | null;
  fileName: string;
  onReview: () => void;
};

export function ImportFeedback({ result, error, fileName, onReview }: ImportFeedbackProps) {
  const { t } = useTranslation();
  const icons = useIconColors();

  if (error !== null) {
    const kind = importErrorKind(error);
    const key = `bank.error.${kind}`;
    return (
      <Card testID="import-error" accessibilityRole="alert" className="gap-2 border-[1.5px] border-err-line p-5">
        <AlertTriangle size={20} color={icons.destructive} />
        <Heading className={type.itemTitle}>{t(`${key}.title`)}</Heading>
        <Text className={type.meta}>{t(`${key}.body`, { file: fileName })}</Text>
      </Card>
    );
  }
  if (!result) return null;

  const c = result.counts;
  if (allDuplicate(c)) {
    return (
      <Card testID="import-all-duplicate" className="gap-2 p-5">
        <Heading className={type.itemTitle}>{t("bank.error.allDuplicate.title")}</Heading>
        <Text className={type.meta}>{t("bank.error.allDuplicate.body", { count: c.total })}</Text>
      </Card>
    );
  }

  return (
    <Card testID="import-summary" className="gap-3 p-5">
      <Check size={20} color={icons.ok} />
      <VStack space="xs">
        <Heading className={type.itemTitle}>{t("bank.summary.title")}</Heading>
        <Text className={type.body}>{t("bank.summary.counts", { total: c.total, new: c.new, duplicate: c.duplicate })}</Text>
        {c.autoConfirmed > 0 ? <Text className={type.meta}>{t("bank.summary.auto", { count: c.autoConfirmed })}</Text> : null}
        {c.skipped > 0 ? <Text className="text-[13px] text-warn">{t("bank.summary.skipped", { count: c.skipped })}</Text> : null}
      </VStack>
      {c.needsReview > 0 ? (
        <Button testID="import-review" className="self-start" onPress={onReview}>
          <ButtonText>{t("bank.summary.reviewCta", { count: c.needsReview })}</ButtonText>
        </Button>
      ) : null}
    </Card>
  );
}
