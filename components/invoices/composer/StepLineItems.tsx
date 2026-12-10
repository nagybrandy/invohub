// components/invoices/composer/StepLineItems.tsx
// "Mit számlázol?" — the line items section of the one-page composer
// (redesign 2026-11, SPEC §8.5): a header line and one row per item when the
// section is wide enough, Megnevezés-over-numbers cards otherwise (the choice
// is CONTAINER-driven: the section measures itself with onLayout, the window
// width ignores the sidebar and the preview column). Below the rows: "+ Új
// tétel", the "Gyors hozzáadás" chips (the user's first five products) and the
// totals block. The "Bruttó összegek megadása" switch flips the unit-price
// field between net and gross entry (the stored price is always net).
import * as React from "react";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { ComposerSection } from "@/components/invoices/composer/ComposerSection";
import { ComposerTotals } from "@/components/invoices/composer/ComposerTotals";
import { LineItemRow } from "@/components/invoices/composer/LineItemRow";
import { groupVatRows } from "@/components/invoices/composer/composer-logic";
import { QUICK_PRODUCT_COUNT } from "@/components/invoices/composer/composer-view";
import {
  COMPOSER_GRID_COLUMNS,
  denseColumns,
  isCompactWidth,
  lineItemLayoutForWidth,
} from "@/components/invoices/composer/grid-columns";
import { vatCategoryHintKey, vatNoticeKey, vatNoticesForLine, type VatNoticeBuyer } from "@/lib/invoices/vat-notices";
import { summarizeFinalInvoice } from "@/lib/invoices/advance-deduction";
import type { OpenAdvanceOffer } from "@/lib/invoices/advance-offer";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { InvoiceCurrency, InvoiceLineItem } from "@/lib/invoices/types";
import type { UnitPriceMode } from "@/lib/invoices/unit-price";
import type { Product } from "@/lib/products/service";
import { useMeasuredWidth } from "@/lib/ui/use-measured-width";

export function StepLineItems({
  lineItems,
  currency,
  products,
  onUpdate,
  onAdd,
  onAddFromProduct,
  onRemove,
  previousItemCount = 0,
  onLoadPreviousItems,
  isModification = false,
  buyer = {},
  error,
  focusField,
  onFocusHandled,
  openAdvances = [],
  onAddAdvances,
  dense = false,
  aam = false,
  buyerHasTaxNumber = true,
  t,
}: {
  lineItems: InvoiceLineItem[];
  currency: InvoiceCurrency;
  products: Product[];
  onUpdate: (id: string, patch: Partial<InvoiceLineItem>) => void;
  onAdd: () => void;
  onAddFromProduct: (product: Product) => void;
  onRemove: (id: string) => void;
  /** Lines of the picked partner's last invoice, offered as "Előző tételek betöltése". */
  previousItemCount?: number;
  onLoadPreviousItems?: () => void;
  /**
   * Helyesbítő (modify) draft: it starts as reversing line + editable copy
   * per original line (lib/invoices/modification-lines.ts). Shows the hint
   * and lets a quantity stay negative instead of being clamped to 0.
   */
  isModification?: boolean;
  /** Buyer tax data, for the EU-code warnings (validation #69). */
  buyer?: VatNoticeBuyer;
  /** "Legalább egy tételt adj meg." — shown under the rows. */
  error?: string;
  /** The composer's focusField; "lineItem-0-description" focuses the first description. */
  focusField?: string | null;
  onFocusHandled?: () => void;
  /** Végszámla: the partner's open előlegszámlák, offered as "Előleg levonása". */
  openAdvances?: OpenAdvanceOffer[];
  onAddAdvances?: (advanceIds: string[]) => void;
  /** Table view: the lines as a compact table (spec 2026-12-05 §2.5). */
  dense?: boolean;
  /** AAM user (company.vatExempt): one Összesen column, no ÁFA picker. Presentation only. */
  aam?: boolean;
  /** Buyer has a tax number / EU VAT number: fordított adózás is offered only then. */
  buyerHasTaxNumber?: boolean;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const totals = calculateInvoiceTotals(lineItems);
  const finalSummary = summarizeFinalInvoice(lineItems);
  const vatRows = groupVatRows(lineItems);
  const [priceMode, setPriceMode] = React.useState<UnitPriceMode>("net");
  const { width, onLayout } = useMeasuredWidth();
  const layout = lineItemLayoutForWidth(width, dense);
  const columns = dense ? denseColumns(aam) : COMPOSER_GRID_COLUMNS;
  const compact = layout === "stacked" && isCompactWidth(width);
  const quickProducts = products.slice(0, QUICK_PRODUCT_COUNT);
  const grossEntry = priceMode === "gross";

  const unitPriceHeader = `${t("invoices.lineItemEditor.unitPrice")} (${t(
    grossEntry ? "invoices.lineItemEditor.priceGross" : "invoices.lineItemEditor.priceNet"
  )})`;

  return (
    <ComposerSection
      title={t("invoices.sections.lineItems")}
      testID="composer-section-items"
      action={
        <HStack className="items-center gap-2" testID="unit-price-mode">
          <Text className="text-[13px] font-semibold text-ink">{t("invoices.fields.grossToggle")}</Text>
          <Switch
            value={grossEntry}
            onValueChange={(on) => setPriceMode(on ? "gross" : "net")}
            accessibilityLabel={t("invoices.fields.grossToggle")}
            testID="unit-price-mode-switch"
          />
        </HStack>
      }
    >
      <Box onLayout={onLayout} testID="line-items-container">
        {isModification ? (
          <Box
            className="mb-3 rounded-control border border-line-strong bg-neutral-wash px-3 py-2"
            testID="modification-draft-hint"
          >
            <Text className="text-sm text-ink">{t("invoices.correction.draftHint")}</Text>
          </Box>
        ) : null}

        {layout === "row" ? (
          <Box className="flex-row gap-2 pb-1" testID="line-items-grid-header">
            {columns.map((col) => (
              <Box key={col.key} className={col.className}>
                {col.labelKey ? (
                  <Text
                    className={`${dense ? "text-[11px]" : "text-xs"} text-muted-ink ${col.key === "total" || col.key === "net" || col.key === "gross" ? "text-right" : ""} ${
                      col.key === "quantity" || col.key === "unitPrice" ? "pr-1" : ""
                    }`}
                  >
                    {col.key === "unitPrice" ? unitPriceHeader : t(col.labelKey)}
                  </Text>
                ) : null}
              </Box>
            ))}
          </Box>
        ) : null}

        <Box testID={dense ? "line-items-table" : undefined}>
          {lineItems.map((item, index) => (
            <LineItemRow
              key={item.id}
              layout={layout}
              compact={compact}
              index={index}
              item={item}
              currency={currency}
              products={products}
              canDelete={lineItems.length > 1}
              allowNegativeQuantity={isModification}
              priceMode={priceMode}
              dense={dense}
              aam={aam}
              buyerHasTaxNumber={buyerHasTaxNumber}
              focusDescription={index === 0 && focusField === "lineItem-0-description"}
              onFocusHandled={onFocusHandled}
              onChange={(patch) => onUpdate(item.id, patch)}
              onRemove={() => onRemove(item.id)}
              onFillFromProduct={(product) =>
                onUpdate(item.id, {
                  description: product.name,
                  unitPrice: product.unitPrice,
                  unit: product.unit ?? "db",
                })
              }
              t={t}
            />
          ))}
        </Box>

        {lineItems.map((item, index) => {
          const hintKey = vatCategoryHintKey(item.vatCategory);
          const notices = vatNoticesForLine(item.vatCategory, buyer);
          if (!hintKey && notices.length === 0) return null;
          return (
            <Box key={`${item.id}-vat-guidance`} className="mt-2 gap-1" testID={`line-${index}-vat-guidance`}>
              {notices.map((kind) => (
                <Text
                  key={kind}
                  accessibilityRole="alert"
                  className="text-[13px] font-semibold text-err"
                  testID={`line-${index}-vat-notice-${kind}`}
                >
                  {t(vatNoticeKey(kind))}
                </Text>
              ))}
              {hintKey && notices.length === 0 ? (
                <Text className="text-[13px] text-muted-ink" testID={`line-${index}-vat-hint`}>
                  {t(hintKey)}
                </Text>
              ) : null}
            </Box>
          );
        })}

        {error ? (
          <Text accessibilityRole="alert" className="mt-2 text-[13px] font-semibold text-err" testID="composer-items-error">
            {error}
          </Text>
        ) : null}

        <Box className="mt-3 flex-row flex-wrap items-center gap-x-3 gap-y-2">
          <Button variant="secondary" size="sm" onPress={onAdd} testID="composer-add-item">
            <ButtonText>+ {t("composer.addItem")}</ButtonText>
          </Button>
          {previousItemCount > 0 && onLoadPreviousItems ? (
            <Button variant="secondary" size="sm" onPress={onLoadPreviousItems} testID="composer-load-previous-items">
              <ButtonText>{t("invoices.composer.loadPreviousItems")}</ButtonText>
            </Button>
          ) : null}
          {quickProducts.length > 0 ? (
            <Box className="max-w-full flex-row flex-wrap items-center gap-2" testID="composer-quick-add">
              <Text className="text-[13px] text-muted-ink">{t("composer.quickAdd")}</Text>
              {quickProducts.map((product) => (
                <Pressable
                  key={product.id}
                  onPress={() => onAddFromProduct(product)}
                  accessibilityRole="button"
                  testID={`composer-quick-add-${product.id}`}
                  className="min-h-10 justify-center rounded-full border border-dashed border-line-strong px-3 data-[hover=true]:bg-neutral-wash"
                >
                  <Text className="text-[13px] text-ink">{product.name}</Text>
                </Pressable>
              ))}
            </Box>
          ) : null}
        </Box>

        {openAdvances.length > 0 && onAddAdvances ? (
          <Box
            className="mt-3 rounded-control border border-line-strong bg-neutral-wash px-3 py-3"
            testID="composer-advance-offer"
          >
            <Text className="mb-2 text-sm font-semibold text-ink">
              {t("invoices.finalInvoice.offerTitle", { count: openAdvances.length })}
            </Text>
            <Box className="flex-row flex-wrap items-center gap-2">
              {openAdvances.map((offer) => (
                <Button
                  key={offer.id}
                  variant="secondary"
                  size="sm"
                  onPress={() => onAddAdvances([offer.id])}
                  testID={`composer-advance-add-${offer.id}`}
                >
                  <ButtonText>{t("invoices.finalInvoice.offerAdd", { number: offer.invoiceNumber })}</ButtonText>
                </Button>
              ))}
              {openAdvances.length > 1 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => onAddAdvances(openAdvances.map((offer) => offer.id))}
                  testID="composer-advance-add-all"
                >
                  <ButtonText>{t("invoices.finalInvoice.offerAddAll")}</ButtonText>
                </Button>
              ) : null}
            </Box>
          </Box>
        ) : null}

        <ComposerTotals
          leadRows={
            finalSummary
              ? [
                  { key: "advance-full", label: t("invoices.finalInvoice.fullAmount"), amount: finalSummary.fullGross },
                  ...finalSummary.deductions.map((d) => ({
                    key: `advance-${d.advanceInvoiceId}`,
                    label: t("invoices.finalInvoice.deduction", { number: d.advanceInvoiceNumber }),
                    amount: d.gross,
                  })),
                ]
              : undefined
          }
          netLabel={t("invoices.totals.netTotal")}
          net={totals.subtotal}
          vatRows={
            vatRows.length > 0
              ? vatRows.map((row) => ({
                  key: row.key,
                  label: t("invoices.composer.vatRowLabel", { label: row.label }),
                  amount: row.vat,
                }))
              : [{ key: "empty", label: t("invoices.composer.vatRowEmpty"), amount: 0 }]
          }
          grossLabel={t(finalSummary ? "invoices.finalInvoice.payable" : "invoices.totals.grossTotal")}
          gross={totals.totalAmount}
          currency={currency}
        />
      </Box>
    </ComposerSection>
  );
}
