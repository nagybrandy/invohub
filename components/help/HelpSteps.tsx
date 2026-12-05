// components/help/HelpSteps.tsx
// The numbered written guide — the primary content while no recording exists.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Highlighted } from "@/components/help/Highlighted";
import { Box } from "@/components/ui/box";
import { HelpHeading } from "@/components/help/HelpHeading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { pickText } from "@/lib/help";
import { highlightQuery } from "@/lib/help/search";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";

export function HelpSteps({ video, locale, query = "", hideHeading = false, headingRef }: { video: HelpVideo; locale: HelpLocale; query?: string; hideHeading?: boolean; headingRef?: React.Ref<unknown> }) {
  const { t } = useTranslation();
  return (
    <VStack testID="help-steps" space="md">
      {hideHeading ? null : (
        <Box testID="help-steps-heading" ref={headingRef as React.Ref<never>}>
          <HelpHeading level={2} className="font-heading text-[17px] font-bold text-ink">
            {t("help.steps")}
          </HelpHeading>
        </Box>
      )}
      <VStack space="md">
        {video.steps.map((step) => (
          <HStack key={step.n} space="md" className="items-start">
            <Box className="h-7 w-7 items-center justify-center rounded-full bg-primary-wash">
              <Text className="text-[13px] font-bold text-navy">{step.n}</Text>
            </Box>
            <Box className="min-w-0 flex-1 pt-0.5">
              <Highlighted segments={highlightQuery(pickText(step.text, locale), query)} className="text-sm leading-[21px] text-ink" />
            </Box>
          </HStack>
        ))}
      </VStack>
    </VStack>
  );
}
