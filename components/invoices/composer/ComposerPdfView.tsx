// components/invoices/composer/ComposerPdfView.tsx
// The composer's PDF view (spec docs/plans/2026-12-05-composer-pdf-view-redesign.md
// §2.2): the invoice as an in-app paper (InvoicePaper, same content source as
// the PDF) whose parts are buttons. Activating one opens that field's editor —
// a popover on desktop, a bottom sheet on phones — over the SAME composer
// state, so the paper updates live and nothing is pending on close. Around
// the paper: the stage toolbar (hint, zoom, "Pontos PDF megnyitása") and the
// "Kiállításhoz még kell" rail. State, validation and saving stay in
// useInvoiceComposer; the region statuses come from composer-regions.ts.
import * as React from "react";
import { Platform, ScrollView, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Minus, Plus } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Pressable } from "@/components/ui/pressable";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { PaperRegion } from "@/components/invoices/composer/PaperRegion";
import { RegionEditorBody } from "@/components/invoices/composer/RegionEditors";
import {
  regionForFocusField,
  type ComposerRegions,
  type RegionId,
} from "@/components/invoices/composer/composer-regions";
import {
  PAPER_DESIGN_WIDTH,
  RAIL_MIN_WIDTH,
  editorPresentation,
  paperScaleForWidth,
  popoverPosition,
  type PopoverPosition,
} from "@/components/invoices/composer/composer-view";
import type { InvoiceComposerState } from "@/components/invoices/composer/useInvoiceComposer";
import { InvoicePaper, type RenderRegion } from "@/components/invoices/paper/InvoicePaper";
import { usePdfTemplate } from "@/hooks/usePdfTemplate";
import { buildDocumentContent } from "@/lib/invoices/document-content";
import { DEFAULT_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";
import { useMeasuredWidth } from "@/lib/ui/use-measured-width";

const MIN_SCALE = 0.4;
const MAX_SCALE = 3;
const ZOOM_STEP = 0.1;
const POPOVER_WIDTH = 440;
const POPOVER_HEIGHT = 480;

/** `line:<id>` shares the "line" label; every other id is its own label key. */
function labelKeyOf(id: string): string {
  return `composer.region.label.${id.startsWith("line:") ? "line" : id}`;
}

export type ComposerPdfViewProps = {
  composer: InvoiceComposerState;
  regions: ComposerRegions;
  /** Opens the real draft PDF (the existing preview sheet). */
  onOpenExactPdf: () => void;
  /** Asks the view to open a region (the missing-count chip); a new nonce re-opens the same one. */
  openRequest?: { id: RegionId; nonce: number } | null;
};

export function ComposerPdfView({ composer, regions, onOpenExactPdf, openRequest }: ComposerPdfViewProps) {
  const { t, focusField, clearFocusField, lineItems } = composer;
  const icons = useIconColors();
  const { width, height: windowHeight } = useWindowDimensions();
  const stage = useMeasuredWidth();
  const { template } = usePdfTemplate();
  const [openId, setOpenId] = React.useState<RegionId | null>(null);
  const [zoom, setZoom] = React.useState<number | null>(null);
  const regionRefs = React.useRef<Record<string, { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>>({});
  const areaRef = React.useRef<{ measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const [popoverPos, setPopoverPos] = React.useState<PopoverPosition | null>(null);
  const refFor = (id: string) => (node: unknown) => {
    regionRefs.current[id] = node as never;
  };
  const presentation = editorPresentation(width);
  const railBeside = width >= RAIL_MIN_WIDTH;
  const phone = presentation === "sheet";
  const scale = zoom ?? paperScaleForWidth(stage.measured ? stage.width : width);

  const content = React.useMemo(
    () =>
      buildDocumentContent({
        // The paper shows every line the user has (also the empty one that
        // carries the red "!"); the PDF preview only prints described lines.
        invoice: { ...composer.draftInvoice, clientName: composer.clientName.trim(), lineItems },
        company: composer.company ?? undefined,
        buyer: {
          address: composer.clientAddress.trim() || undefined,
          city: composer.clientCity.trim() || undefined,
          zipCode: composer.clientZip.trim() || undefined,
          country: composer.clientCountry.trim() || undefined,
          euVatNumber: composer.clientEuVatNumber.trim() || undefined,
        },
        template: template ?? DEFAULT_PDF_TEMPLATE,
      }),
    [
      composer.draftInvoice,
      lineItems,
      composer.company,
      composer.clientAddress,
      composer.clientCity,
      composer.clientZip,
      composer.clientCountry,
      composer.clientEuVatNumber,
      template,
    ]
  );

  const open = React.useCallback((id: RegionId) => setOpenId(id), []);
  const close = React.useCallback(() => {
    setOpenId((current) => {
      // Focus returns to the region that opened the editor (web).
      if (current && Platform.OS === "web" && typeof document !== "undefined") {
        const el = document.querySelector(`[data-testid="composer-region-${current}"]`) as HTMLElement | null;
        setTimeout(() => el?.focus?.(), 0);
      }
      return null;
    });
  }, []);

  // A failed Kiállítás sets the hook's focusField to the first failing field:
  // open that region's editor (spec §2.4).
  React.useEffect(() => {
    if (!focusField) return;
    const id = regionForFocusField(focusField, lineItems);
    if (!id) return;
    setOpenId(id);
    clearFocusField?.();
  }, [focusField, lineItems, clearFocusField]);

  React.useEffect(() => {
    if (openRequest) setOpenId(openRequest.id);
  }, [openRequest]);

  // Anchor the popover to the clicked region: under it, flipped above near the
  // bottom edge of the window (falls back to the stage's top-right corner when
  // the region cannot be measured).
  React.useEffect(() => {
    setPopoverPos(null);
    if (!openId || presentation !== "popover") return;
    const anchor = regionRefs.current[openId];
    const area = areaRef.current;
    if (!anchor?.measureInWindow || !area?.measureInWindow) return;
    area.measureInWindow((cx, cy, cw) => {
      anchor.measureInWindow!((ax, ay, aw, ah) => {
        setPopoverPos(
          popoverPosition({
            anchor: { x: ax, y: ay, width: aw, height: ah },
            container: { x: cx, y: cy, width: cw },
            windowHeight,
            popover: { width: POPOVER_WIDTH, height: POPOVER_HEIGHT },
          })
        );
      });
    });
  }, [openId, presentation, windowHeight, scale]);

  // Web: scroll the popover into view and move focus into it (Esc / Kész
  // return focus to the region, see close()).
  React.useEffect(() => {
    if (!openId || presentation !== "popover" || Platform.OS !== "web" || typeof document === "undefined") return;
    const timer = setTimeout(() => {
      const panel = document.querySelector('[data-testid="composer-editor-popover"]') as HTMLElement | null;
      if (!panel) return;
      panel.scrollIntoView?.({ block: "nearest" });
      const first = panel.querySelector("input, textarea, select, button, [tabindex='0']") as HTMLElement | null;
      (first ?? panel).focus?.();
    }, 0);
    return () => clearTimeout(timer);
  }, [openId, popoverPos, presentation]);

  // Esc closes the open editor (web).
  React.useEffect(() => {
    if (!openId || Platform.OS !== "web" || typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openId, close]);

  const renderRegion: RenderRegion = (id, children) => {
    const state = regions.regions[id] ?? { status: "filled" as const };
    const red = state.status === "missing" || state.status === "error";
    // The page banner already explains an incomplete company profile: the
    // region only says what is missing and opens Settings.
    const sellerBroken = id === "seller" && red;
    return (
      <PaperRegion
        ref={refFor(id)}
        id={id}
        label={t(labelKeyOf(id))}
        status={state.status}
        stateText={state.status === "filled" ? undefined : t(`composer.region.state.${state.status}`)}
        message={sellerBroken ? t("composer.region.sellerMissing") : red && state.messageKey ? t(state.messageKey) : undefined}
        defaultTag={t("composer.region.state.defaultTag")}
        active={openId === id}
        minTargetPx={(red ? 56 : 44) / scale}
        onPress={() => (sellerBroken ? router.push(routes.settingsCompany) : open(id))}
      >
        {children}
      </PaperRegion>
    );
  };

  const lineIds = lineItems.map((item) => item.id);
  const addLineState = regions.regions.addLine?.status ?? "filled";

  const todo = (
    <Box className="gap-2 rounded-card border border-line bg-surface p-3" testID="composer-todo-rail" accessibilityLiveRegion="polite">
      <Heading className="text-sm font-semibold text-ink">{t("composer.todo.title")}</Heading>
      {regions.missingForIssue.length === 0 ? (
        <Text className="text-[13px] text-ok" testID="composer-todo-done">
          {t("composer.todo.allDone")}
        </Text>
      ) : (
        regions.missingForIssue.map((id) => (
          <Pressable
            key={id}
            onPress={() => open(id)}
            accessibilityRole="button"
            testID={`composer-todo-${id}`}
            className="min-h-11 flex-row items-center gap-2 rounded-control px-2 data-[hover=true]:bg-neutral-wash"
          >
            <Box className="h-[18px] w-[18px] items-center justify-center rounded-sm bg-[#B3261E]">
              <Text className="text-[12px] font-bold text-white">!</Text>
            </Box>
            <Text className="flex-1 text-[13px] text-ink">{t(labelKeyOf(id))}</Text>
          </Pressable>
        ))
      )}
    </Box>
  );

  const title = openId ? t("composer.region.editorTitle", { field: t(labelKeyOf(openId)) }) : "";
  const done = (
    <Button variant="secondary" size="form" onPress={close} testID="composer-editor-done" className="phone:flex-1">
      <ButtonText>{t("composer.region.done")}</ButtonText>
    </Button>
  );

  return (
    <Box className={railBeside ? "flex-row items-start gap-6" : "gap-4"} testID="composer-pdf-view">
      <Box className="min-w-0 flex-1 gap-3" onLayout={stage.onLayout}>
        {phone ? todo : null}
        {/* Stage toolbar */}
        <Box className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="w-full text-[13px] text-muted-ink">{t("composer.pdf.hint")}</Text>
          <Box className="flex-row items-center gap-1">
            <Button
              variant="tertiary"
              size="sm"
              onPress={() => setZoom(Math.max(MIN_SCALE, scale - ZOOM_STEP))}
              accessibilityLabel={t("composer.pdf.zoomOut")}
              testID="composer-zoom-out"
            >
              <Minus size={16} color={icons.foreground} />
            </Button>
            <Text className="w-12 text-center text-[13px] tabular-nums text-ink">{Math.round(scale * 100)}%</Text>
            <Button
              variant="tertiary"
              size="sm"
              onPress={() => setZoom(Math.min(MAX_SCALE, scale + ZOOM_STEP))}
              accessibilityLabel={t("composer.pdf.zoomIn")}
              testID="composer-zoom-in"
            >
              <Plus size={16} color={icons.foreground} />
            </Button>
            <Button variant="secondary" size="sm" onPress={onOpenExactPdf} testID="composer-open-exact-pdf">
              <ButtonText>{t("composer.pdf.openExactPdf")}</ButtonText>
            </Button>
          </Box>
        </Box>

        {/* The paper (one growing sheet) */}
        <View ref={areaRef as never} collapsable={false} className="relative rounded-card bg-neutral-wash p-3">
          <ScrollView horizontal={scale * PAPER_DESIGN_WIDTH > stage.width && stage.measured} contentContainerClassName="items-start">
            <InvoicePaper
              content={content}
              lineIds={lineIds}
              scale={scale}
              renderRegion={renderRegion}
              showEmptyExchangeRate={regions.regions.exchangeRate !== undefined}
              emptyBuyerLabel={t("composer.pdf.emptyBuyer")}
              emptyLineLabel={t("composer.pdf.emptyLine")}
              emptyNotesLabel={t("composer.pdf.emptyNotes")}
            />
          </ScrollView>

          {presentation === "popover" && openId ? (
            <View
              role="dialog"
              accessibilityLabel={title}
              accessibilityViewIsModal
              testID="composer-editor-popover"
              className="absolute z-30 max-h-[560px] w-[440px] max-w-full gap-3 rounded-menu border border-line-strong bg-surface p-4 shadow-menu"
              style={popoverPos ? { top: popoverPos.top, left: popoverPos.left } : { top: 16, right: 16 }}
            >
              <Heading className="text-sm font-semibold text-ink">{title}</Heading>
              <ScrollView keyboardShouldPersistTaps="handled" className="max-h-[420px]">
                <RegionEditorBody id={openId} composer={composer} />
              </ScrollView>
              <Box className="flex-row justify-end">{done}</Box>
            </View>
          ) : null}
        </View>

        {/* Editor chrome: not printed */}
        <PaperRegion
          ref={refFor("addLine")}
          id="addLine"
          label={t("composer.region.label.addLine")}
          status={addLineState}
          stateText={addLineState === "filled" ? undefined : t(`composer.region.state.${addLineState}`)}
          onPress={() => composer.addLineItem()}
        >
          <Text className="px-2 text-sm font-semibold text-primary">+ {t("composer.region.label.addLine")}</Text>
        </PaperRegion>

        <PaperRegion
          ref={refFor("dispatch")}
          id="dispatch"
          label={t("composer.region.label.dispatch")}
          status="filled"
          active={openId === "dispatch"}
          onPress={() => open("dispatch")}
        >
          <Text className="px-2 text-sm font-semibold text-primary">{t("composer.region.label.dispatch")}</Text>
        </PaperRegion>

        {railBeside || phone ? null : todo}
      </Box>

      {railBeside ? <Box className="w-[300px] shrink-0">{todo}</Box> : null}

      {presentation === "sheet" ? (
        <Sheet
          open={openId !== null}
          onClose={close}
          title={title}
          presentation="sheet"
          footer={done}
          testID="composer-editor-sheet"
        >
          {openId ? <RegionEditorBody id={openId} composer={composer} /> : null}
        </Sheet>
      ) : null}
    </Box>
  );
}
