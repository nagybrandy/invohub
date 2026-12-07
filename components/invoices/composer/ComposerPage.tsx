// components/invoices/composer/ComposerPage.tsx
// The one-page skeleton shared by Új számla, Piszkozat szerkesztése and Új
// nyugta (redesign 2026-11, SPEC §8, tokens.md §6.18): breadcrumb, a sticky
// action bar (h1 + "Előnézet"), the form sections, an optional preview and a
// sticky bottom bar. The preview is closed on load: from 1100px "Előnézet"
// opens it as a 420px column beside the form, below that as a Sheet.
import * as React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from "react-native";
import { ChevronLeft, FileText } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { router } from "expo-router";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Sheet } from "@/components/ui/sheet";
import { Breadcrumb, parentBreadcrumb, type BreadcrumbItem } from "@/components/layout/Breadcrumb";
import { previewPresentation } from "@/components/invoices/composer/composer-view";
import { LAYOUT } from "@/lib/theme/layout";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type ComposerPageProps = {
  breadcrumb: BreadcrumbItem[];
  title: string;
  /** Shorter heading on phones ("Új számla"); `title` stays its accessible label. */
  phoneTitle?: string;
  /** Small status text left of the preview button (unsaved / saved at). Hidden on phones. */
  status?: React.ReactNode;
  /**
   * Renders the preview body; called only while the preview is open, so nothing
   * is fetched before "Előnézet" is pressed. Receives the close handler and the
   * frame height that fits the current presentation. Omit for no preview button.
   */
  renderPreview?: (args: { onClose: () => void; height: number }) => React.ReactNode;
  /** Extra controls in the action bar, left of the preview button (the view switch). */
  headerActions?: React.ReactNode;
  /** Rendered between the action bar and the sections (notices, banners). */
  notices?: React.ReactNode;
  /** The sections of the form. */
  children: React.ReactNode;
  /** Sticky bottom bar. */
  bottomBar: React.ReactNode;
  /** Toast overlay etc., rendered above everything. */
  overlay?: React.ReactNode;
  testID?: string;
};

export function ComposerPage({
  breadcrumb,
  title,
  phoneTitle,
  status,
  headerActions,
  renderPreview,
  notices,
  children,
  bottomBar,
  overlay,
  testID = "composer-page",
}: ComposerPageProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const { width, height } = useWindowDimensions();
  const presentation = previewPresentation(width);
  // Owner 2026-12-05: open by default where the preview is a side column;
  // below 1100px it would be a Sheet over the form, so it starts closed.
  const [previewOpen, setPreviewOpen] = React.useState(() => presentation === "side");
  const side = presentation === "side";
  const phone = width <= LAYOUT.phoneMax;
  const parent = parentBreadcrumb(breadcrumb);
  const hasPreview = Boolean(renderPreview);
  const closePreview = React.useCallback(() => setPreviewOpen(false), []);

  // The sheet (below 1100) leaves 96px at the top on phones; a dialog above 700.
  const sheetHeight = Math.max(360, Math.round(height - (phone ? 96 : 200) - 120));
  const sideHeight = Math.max(480, Math.round(height - 220));

  return (
    <Box className="flex-1 bg-canvas" testID={testID}>
      {overlay}
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          className="flex-1"
          // The action bar (index 1) sticks to the top while the form scrolls.
          stickyHeaderIndices={[1]}
          contentContainerClassName="w-full max-w-[1400px] pb-10"
          keyboardShouldPersistTaps="handled"
        >
          {phone ? (
            <Box />
          ) : (
            <Box className="px-4 pt-3 tab:px-6">
              <Breadcrumb items={breadcrumb} />
            </Box>
          )}

          <Box
            className={`bg-canvas tab:px-6 ${phone ? "pb-1 pl-1.5 pr-3 pt-0" : "px-4 pb-2 pt-1"}`}
            testID="composer-action-bar"
          >
            <HStack className={`min-h-[42px] items-center justify-between ${phone ? "gap-2" : "gap-3"}`}>
              {phone && parent ? (
                <Pressable
                  onPress={() => router.push(parent.href!)}
                  accessibilityRole="link"
                  accessibilityLabel={parent.label}
                  testID="composer-back"
                  className="h-11 w-11 shrink-0 items-center justify-center"
                >
                  <ChevronLeft size={22} color={icons.foreground} />
                </Pressable>
              ) : null}
              <Heading
                className={`${phone ? "truncate whitespace-nowrap text-xl font-bold text-ink" : type.pageTitle} min-w-0 flex-1`}
                accessibilityRole="header"
                accessibilityLabel={phone && phoneTitle ? title : undefined}
                numberOfLines={phone ? 1 : undefined}
              >
                {phone ? (phoneTitle ?? title) : title}
              </Heading>
              <HStack className={`shrink-0 items-center ${phone ? "gap-2" : "gap-3"}`}>
                {status && !phone ? <Box>{status}</Box> : null}
                {headerActions}
                {hasPreview ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => setPreviewOpen((open) => !open)}
                    accessibilityLabel={t("invoices.composer.openFullPreview")}
                    aria-expanded={previewOpen}
                    className={previewOpen ? "border-primary" : ""}
                    testID="composer-open-preview"
                  >
                    <FileText size={16} color={icons.foreground} />
                    {phone ? null : <ButtonText>{t("invoices.composer.openFullPreview")}</ButtonText>}
                  </Button>
                ) : null}
              </HStack>
            </HStack>
          </Box>

          <Box className="px-4 tab:px-6">
            {notices}
            <Box className={side && previewOpen && hasPreview ? "flex-row items-start gap-6" : ""}>
              <Box className="min-w-0 flex-1" testID="composer-form-column">
                {children}
              </Box>
              {side && previewOpen && hasPreview ? (
                <Box className="sticky top-20 w-[420px] shrink-0" testID="composer-side-preview">
                  {renderPreview!({ onClose: closePreview, height: sideHeight })}
                </Box>
              ) : null}
            </Box>
          </Box>
        </ScrollView>
      </KeyboardAvoidingView>

      {bottomBar}

      {hasPreview && !side ? (
        <Sheet
          open={previewOpen}
          onClose={closePreview}
          presentation="auto"
          maxWidth={640}
          topOffset={96}
          hideHeader
          accessibilityLabel={t("composer.previewSheetTitle")}
          testID="composer-preview-sheet"
        >
          {previewOpen ? (
            <Box className="pb-2">{renderPreview!({ onClose: closePreview, height: sheetHeight })}</Box>
          ) : null}
        </Sheet>
      ) : null}
    </Box>
  );
}
