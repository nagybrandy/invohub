// components/invoices/composer/ComposerPdfView.tsx
// The composer's PDF view (spec docs/plans/2026-12-05-composer-pdf-view-redesign.md
// §2.2, drawn per docs/plans/2026-12-05-composer-real-invoice-view.md): the
// invoice exactly as it will be issued. The SERVER runs the real PDF renderer
// over the unsaved draft and returns what it drew (usePaperLayout), PaperCanvas
// replays that as SVG, and a hotspot over each reported rect makes every part a
// button. Activating one opens that field's editor —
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
import { RegionHotspot } from "@/components/invoices/composer/RegionHotspot";
import { RegionEditorBody } from "@/components/invoices/composer/RegionEditors";
import {
  regionForFocusField,
  type ComposerRegions,
  type RegionId,
} from "@/components/invoices/composer/composer-regions";
import { buildHotspots } from "@/components/invoices/composer/paper-hotspots";
import {
  PAPER_DESIGN_WIDTH,
  PAPER_MAX_SCALE,
  RAIL_MIN_WIDTH,
  nearestHotspotIndex,
  tapPointInLayer,
  editorPresentation,
  hotspotHitSlop,
  paperScaleForWidth,
  popoverPosition,
} from "@/components/invoices/composer/composer-view";
import type { InvoiceComposerState } from "@/components/invoices/composer/useInvoiceComposer";
import { PAGE_GAP_PX, PaperCanvas } from "@/components/invoices/paper/PaperCanvas";
import { usePaperLayout } from "@/hooks/usePaperLayout";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";
import { useMeasuredWidth } from "@/lib/ui/use-measured-width";
import { usePaperFonts } from "@/lib/ui/use-paper-fonts";

const MIN_SCALE = 0.4;
const MAX_SCALE = 3;
const ZOOM_STEP = 0.1;
const POPOVER_WIDTH = 440;
const POPOVER_HEIGHT = 480;
/** The paper area's padding (p-3), thinner on a phone (p-1). */
const AREA_PAD = 12;
const PHONE_AREA_PAD = 4;
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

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
  const [openId, setOpenId] = React.useState<RegionId | null>(null);
  const [zoom, setZoom] = React.useState<number | null>(null);
  const regionRefs = React.useRef<Record<string, unknown>>({});
  const refFor = (id: string) => (node: unknown) => {
    regionRefs.current[id] = node;
  };
  const presentation = editorPresentation(width);
  const railBeside = width >= RAIL_MIN_WIDTH;
  const phone = presentation === "sheet";
  // On a phone the paper takes the whole width (no rail above it, a thin gutter).
  const areaPad = phone ? PHONE_AREA_PAD : AREA_PAD;
  const stageWidth = stage.measured ? stage.width : width;
  const scale = zoom ?? (phone ? Math.min(PAPER_MAX_SCALE, (stageWidth - areaPad * 2) / PAPER_DESIGN_WIDTH) : paperScaleForWidth(stageWidth));
  const [scrollX, setScrollX] = React.useState(0);
  // While the paper is narrower than the stage it is centred (even grey margins).
  const paperOuter = PAPER_DESIGN_WIDTH * scale + areaPad * 2;
  const scrolls = scale * PAPER_DESIGN_WIDTH > stage.width && stage.measured;
  const centerOffset = !scrolls && stage.measured ? Math.max(0, (stage.width - paperOuter) / 2) : 0;

  // What is asked of the server is exactly what the exact PDF and the save
  // path use: the draft invoice. A line without a description is not issued,
  // so it is not drawn; its red "!" lives on the items table header.
  const layout = usePaperLayout(composer.draftInvoice);
  const fontsReady = usePaperFonts(layout.list?.fonts);
  // A new layout waits for its fonts; until then the previous paper stays.
  const shownList = React.useRef<typeof layout.list>(null);
  if (layout.list && fontsReady) shownList.current = layout.list;
  const list = shownList.current;
  const pageW = list?.pageSize.w ?? A4_WIDTH_PT;
  const pageH = list?.pageSize.h ?? A4_HEIGHT_PT;
  // screen px per PDF point
  const k = (PAPER_DESIGN_WIDTH * scale) / pageW;

  const interactiveIds = React.useMemo(
    () => new Set(Object.keys(regions.regions).filter((id) => id !== "addLine" && id !== "dispatch")),
    [regions.regions]
  );
  const hotspots = React.useMemo(
    () => (list ? buildHotspots({ regions: list.regions, k, ids: interactiveIds }) : []),
    [list, k, interactiveIds]
  );
  const notesOnPaper = hotspots.some((spot) => spot.id === "notes");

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

  // Anchor the popover under the clicked region (flipped above it near the
  // bottom of the page stack): the rect is known from the layout, in the
  // paper area's own coordinates, so nothing is measured.
  const pageStride = pageH * k + PAGE_GAP_PX;
  const stackHeight = (list?.pages.length ?? 1) * pageStride - PAGE_GAP_PX + areaPad * 2;
  const popoverPos = React.useMemo(() => {
    if (!openId || presentation !== "popover") return null;
    const spot = hotspots.find((h) => h.id === openId);
    if (!spot) return null;
    const pos = popoverPosition({
      anchor: { x: spot.rect.x + areaPad - scrollX, y: spot.page * pageStride + spot.rect.y + areaPad, width: spot.rect.w, height: spot.rect.h },
      container: { x: 0, y: 0, width: PAPER_DESIGN_WIDTH * scale + areaPad * 2 },
      windowHeight: stackHeight,
      popover: { width: POPOVER_WIDTH, height: POPOVER_HEIGHT },
    });
    return { ...pos, left: pos.left + centerOffset };
  }, [openId, presentation, hotspots, pageStride, stackHeight, scale, areaPad, scrollX, centerOffset]);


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

  const regionView = (id: string, testID: string | undefined, rect?: { x: number; y: number; w: number; h: number }, slop?: ReturnType<typeof hotspotHitSlop>, children?: React.ReactNode, secondary = false) => {
    const state = regions.regions[id] ?? { status: "filled" as const };
    const red = state.status === "missing" || state.status === "error";
    // The page banner already explains an incomplete company profile: the
    // region only says what is missing and opens Settings.
    const sellerBroken = id === "seller" && red;
    return (
      <RegionHotspot
        key={testID ?? id}
        ref={refFor(testID ?? id)}
        id={id}
        testID={testID}
        label={t(labelKeyOf(id))}
        status={state.status}
        stateText={state.status === "filled" ? undefined : t(`composer.region.state.${state.status}`)}
        message={sellerBroken ? t("composer.region.sellerMissing") : red && state.messageKey ? t(state.messageKey) : undefined}
        defaultTag={t("composer.region.state.defaultTag")}
        active={openId === id}
        rect={rect}
        slop={slop}
        k={k}
        secondary={secondary}
        onPress={() => (sellerBroken ? router.push(routes.settingsCompany) : open(id as RegionId))}
      >
        {children}
      </RegionHotspot>
    );
  };

  /**
   * The hotspots over page `index`. Desktop / tablet: touch targets of at least
   * 44px (56 when red), neighbours splitting the gap. Phone: exact rects plus
   * one tap layer under them that sends a tap to the nearest rect within 22px
   * (overlapping slops would leave only a sliver reachable).
   */
  const overlay = (index: number) => {
    const here = hotspots.filter((spot) => spot.page === index);
    const nodes = here.map((spot) => {
      const state = regions.regions[spot.id];
      const red = state?.status === "missing" || state?.status === "error";
      const slop = phone ? undefined : hotspotHitSlop(spot.rect, here.map((o) => o.rect), red ? 56 : 44);
      return regionView(spot.id, spot.testID, spot.rect, slop, undefined, spot.testID !== `composer-region-${spot.id}`);
    });
    if (!phone) return nodes;
    const onTap = (event: Parameters<typeof tapPointInLayer>[0]) => {
      const point = tapPointInLayer(event);
      if (!point) return;
      const hit = nearestHotspotIndex(point, here.map((o) => o.rect));
      const spot = hit >= 0 ? here[hit] : undefined;
      if (!spot) return;
      if (spot.id === "seller" && (regions.regions.seller?.status ?? "filled") === "error") router.push(routes.settingsCompany);
      else open(spot.id as RegionId);
    };
    return [
      <Pressable
        key="paper-tap"
        testID={`composer-paper-tap-${index}`}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        className="absolute"
        style={{ left: 0, top: 0, width: pageW * k, height: pageH * k }}
        onPress={onTap}
      />,
      ...nodes,
    ];
  };

  /** What is wrong with a region, in words (rail and editor; the paper only carries the "!"). */
  const messageOf = (id: string): string | undefined => {
    const state = regions.regions[id];
    return state && (state.status === "missing" || state.status === "error") && state.messageKey ? t(state.messageKey) : undefined;
  };
  const editorMessage = openId && messageOf(openId) ? (
    <Text className="rounded bg-[#FEF4F3] px-2 py-1 text-[13px] font-semibold text-[#8C1D18]" testID="composer-editor-message">
      {messageOf(openId)}
    </Text>
  ) : null;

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
            <Box className="min-w-0 flex-1">
              <Text className="text-[13px] text-ink">{t(labelKeyOf(id))}</Text>
              {messageOf(id) ? (
                <Text className="text-[12px] text-[#8C1D18]" testID={`composer-todo-message-${id}`}>
                  {messageOf(id)}
                </Text>
              ) : null}
            </Box>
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

  // Editor chrome, not printed. Same ids / refs / testIDs as before, so the
  // missing-chip jump, openRequest and the specs keep working.
  const addLinks = (
    <>
      <RegionHotspot
        ref={refFor("addLine")}
        id="addLine"
        inline
        label={t("composer.region.label.addLine")}
        status={addLineState}
        stateText={addLineState === "filled" ? undefined : t(`composer.region.state.${addLineState}`)}
        onPress={() => composer.addLineItem()}
      >
        <Text className="text-[13px] font-semibold text-primary">
          + {t(phone ? "composer.pdf.addLineShort" : "composer.region.label.addLine")}
        </Text>
      </RegionHotspot>
      {list && !notesOnPaper
        ? (() => {
            const state = regions.regions.notes ?? { status: "filled" as const };
            return (
              <RegionHotspot
                key="notes"
                ref={refFor("notes")}
                id="notes"
                inline
                label={t("composer.pdf.emptyNotes")}
                status={state.status}
                stateText={state.status === "filled" ? undefined : t(`composer.region.state.${state.status}`)}
                active={openId === "notes"}
                onPress={() => open("notes")}
              >
                <Text className="text-[13px] font-semibold text-primary">+ {t("composer.pdf.addNoteShort")}</Text>
              </RegionHotspot>
            );
          })()
        : null}
      <RegionHotspot
        ref={refFor("dispatch")}
        id="dispatch"
        inline
        label={t("composer.region.label.dispatch")}
        status="filled"
        active={openId === "dispatch"}
        onPress={() => open("dispatch")}
      >
        <Text className="text-[13px] font-semibold text-primary">{t("composer.region.label.dispatch")}</Text>
      </RegionHotspot>
    </>
  );

  const viewTools = (
    <>
      <Box className="flex-row items-center gap-1">
        <Button
          variant="tertiary"
          size="sm"
          onPress={() => setZoom(Math.max(MIN_SCALE, scale - ZOOM_STEP))}
          accessibilityLabel={t("composer.pdf.zoomOut")}
          className={phone ? "h-11 w-11" : ""}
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
          className={phone ? "h-11 w-11" : ""}
          testID="composer-zoom-in"
        >
          <Plus size={16} color={icons.foreground} />
        </Button>
      </Box>
      <Button
        variant="secondary"
        size="sm"
        onPress={onOpenExactPdf}
        accessibilityLabel={t("composer.pdf.openExactPdf")}
        testID="composer-open-exact-pdf"
      >
        <ButtonText>{t(phone ? "composer.pdf.openExactPdfShort" : "composer.pdf.openExactPdf")}</ButtonText>
      </Button>
    </>
  );

  return (
    <Box className={railBeside ? "flex-row items-start gap-6" : "gap-4"} testID="composer-pdf-view">
      <Box className={`min-w-0 flex-1 ${phone ? "gap-2" : "gap-3"}`} onLayout={stage.onLayout}>
        {/* One toolbar above the paper: add links, then the view tools */}
        <Box
          role="toolbar"
          accessibilityLabel={t("composer.pdf.toolbarLabel")}
          testID="composer-pdf-toolbar"
        >
          {phone ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="items-center gap-2 px-4"
              className="-mx-4"
              testID="composer-pdf-toolbar-scroll"
            >
              {addLinks}
              {viewTools}
            </ScrollView>
          ) : (
            <Box className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <Box className="flex-row items-center gap-2">{addLinks}</Box>
              <Box className="flex-row items-center gap-2">{viewTools}</Box>
            </Box>
          )}
        </Box>
        {railBeside ? null : (
          <Text className={`${phone ? "text-xs" : "text-[13px] leading-[19px]"} text-muted-ink`} testID="composer-pdf-hint">
            {t(phone ? "composer.pdf.hintShort" : "composer.pdf.hint")}
          </Text>
        )}

        {/* The paper: the real renderer's drawing, one A4 sheet per page */}
        <View
          collapsable={false}
          className={`relative rounded-card bg-neutral-wash ${phone ? "p-1" : "p-3"} ${
            scrolls ? "" : "items-center"
          }`}
        >
          <ScrollView
            horizontal={scrolls}
            contentContainerClassName="items-start"
            testID="composer-paper-scroll"
            onScroll={(event) => setScrollX(event.nativeEvent.contentOffset.x)}
            scrollEventThrottle={16}
          >
            {list ? (
              <PaperCanvas
                list={list}
                k={k}
                logoUri={layout.logoUri}
                renderOverlay={overlay}
                accessibilityLabel={t("composer.pdf.paperLabel")}
              />
            ) : (
              <Box
                className="items-center justify-center gap-3 rounded-sm bg-white p-4"
                style={{ width: PAPER_DESIGN_WIDTH * scale, height: layout.error ? 160 : A4_HEIGHT_PT * k }}
                testID="composer-paper-loading"
              >
                <Text className="text-center text-[13px] text-muted-ink">
                  {layout.error ? t("invoices.preview.loadFailed") : t("invoices.preview.refreshing")}
                </Text>
                {layout.error ? (
                  <Button variant="secondary" size="sm" onPress={layout.retry} testID="composer-paper-retry">
                    <ButtonText>{t("invoices.preview.retry")}</ButtonText>
                  </Button>
                ) : null}
              </Box>
            )}
          </ScrollView>

          {(list && layout.loading) || (list && !fontsReady) ? (
            <Text className="mt-1 text-[12px] text-muted-ink" testID="composer-paper-refreshing" accessibilityLiveRegion="polite">
              {t("invoices.preview.refreshing")}
            </Text>
          ) : null}
          {layout.error && list ? (
            <Box className="mt-2 flex-row flex-wrap items-center gap-2" testID="composer-paper-error">
              <Text className="flex-1 text-[13px] text-[#8C1D18]">{t("composer.pdf.updateFailed")}</Text>
              <Button variant="secondary" size="sm" onPress={layout.retry} testID="composer-paper-retry">
                <ButtonText>{t("invoices.preview.retry")}</ButtonText>
              </Button>
            </Box>
          ) : null}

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
                {editorMessage}
                <RegionEditorBody id={openId} composer={composer} />
              </ScrollView>
              <Box className="flex-row justify-end">{done}</Box>
            </View>
          ) : null}
        </View>

        {railBeside || phone ? null : todo}
      </Box>

      {railBeside ? (
        <Box className="sticky top-16 w-[300px] shrink-0 gap-3" testID="composer-pdf-rail">
          {todo}
          <Text className="text-[13px] leading-[19px] text-muted-ink" testID="composer-pdf-hint">
            {t("composer.pdf.hint")}
          </Text>
        </Box>
      ) : null}

      {presentation === "sheet" ? (
        <Sheet
          open={openId !== null}
          onClose={close}
          title={title}
          presentation="sheet"
          footer={done}
          testID="composer-editor-sheet"
        >
          {editorMessage}
          {openId ? <RegionEditorBody id={openId} composer={composer} /> : null}
        </Sheet>
      ) : null}
    </Box>
  );
}
