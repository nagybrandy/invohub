// components/invoices/composer/RegionEditors.tsx
// The edit surfaces of the composer's PDF view (spec §2.2, §3). Each one is a
// thin form over the composer's existing pieces — no validator, total or
// payload logic lives here:
//   buyer -> StepPartner, dates / payment / currency -> StepDatesPayment,
//   a line item -> LineItemRow (stacked), notes -> a textarea, and the locked
//   regions (seller, bank account, footer, number) point at Settings.
import * as React from "react";
import { router } from "expo-router";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Pressable } from "@/components/ui/pressable";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Text } from "@/components/ui/text";
import { Textarea, TextareaInput } from "@/components/ui/textarea";
import type { DocumentType } from "@/components/invoices/DocumentTypeTabs";
import { DispatchCard } from "@/components/invoices/composer/DispatchCard";
import { LineItemRow } from "@/components/invoices/composer/LineItemRow";
import { MoreSettingsCard } from "@/components/invoices/composer/MoreSettingsCard";
import { StepDatesPayment } from "@/components/invoices/composer/StepDatesPayment";
import { StepPartner } from "@/components/invoices/composer/StepPartner";
import type { RegionId } from "@/components/invoices/composer/composer-regions";
import type { InvoiceComposerState } from "@/components/invoices/composer/useInvoiceComposer";
import { routes } from "@/lib/navigation";

const DATE_REGIONS: string[] = [
  "issueDate",
  "fulfillmentDate",
  "dueDate",
  "paymentMethod",
  "currency",
  "exchangeRate",
];

const DOCUMENT_TYPES: { value: Exclude<DocumentType, "receipt">; i18nKey: string }[] = [
  { value: "invoice", i18nKey: "invoices.documentTypes.invoice" },
  { value: "proforma", i18nKey: "invoices.documentTypes.proforma" },
  { value: "advance", i18nKey: "invoices.documentTypes.advance" },
];

const LOCKED: Record<string, { textKey: string; href: typeof routes.settingsCompany }> = {
  seller: { textKey: "composer.locked.seller", href: routes.settingsCompany },
  bankAccount: { textKey: "composer.locked.bank", href: routes.settingsCompany },
  footer: { textKey: "composer.locked.footer", href: routes.settingsPdf },
  number: { textKey: "composer.locked.number", href: routes.settingsCompany },
};

export function isLockedRegion(id: RegionId): boolean {
  return id in LOCKED;
}

export function LockedRegionInfo({ id, t }: { id: string; t: (key: string) => string }) {
  const info = LOCKED[id];
  return (
    <Box className="gap-2" testID={`composer-locked-${id}`}>
      <Text className="text-sm text-ink">{t(info.textKey)}</Text>
      {id === "number" ? null : (
        <Pressable
          onPress={() => router.push(info.href)}
          accessibilityRole="link"
          testID={`composer-locked-${id}-link`}
          className="min-h-11 justify-center self-start"
        >
          <Text className="text-sm font-semibold text-primary">{t("composer.locked.openSettings")}</Text>
        </Pressable>
      )}
    </Box>
  );
}

export function RegionEditorBody({ id, composer }: { id: RegionId; composer: InvoiceComposerState }) {
  const { t } = composer;

  if (id === "buyer") {
    return (
      <StepPartner {...composer} copyInvoices={composer.mode === "create" ? composer.recentInvoices : undefined} />
    );
  }
  if (DATE_REGIONS.includes(id)) return <StepDatesPayment {...composer} />;
  if (id.startsWith("line:")) return <LineEditor lineId={id.slice(5)} composer={composer} />;
  if (id === "notes") {
    return (
      <Textarea>
        <TextareaInput
          testID="composer-editor-notes"
          accessibilityLabel={t("composer.region.label.notes")}
          value={composer.notes}
          onChangeText={composer.setNotes}
          multiline
        />
      </Textarea>
    );
  }
  if (id === "dispatch") {
    return (
      <Box className="gap-4">
        <DispatchCard {...composer} />
        <MoreSettingsCard {...composer} />
      </Box>
    );
  }
  if (id === "docType") {
    return (
      <SegmentedControl
        fullWidth
        outlined
        value={composer.documentType === "receipt" ? "invoice" : composer.documentType}
        onChange={(value) => composer.setDocumentType(value as DocumentType)}
        accessibilityLabel={t("composer.region.label.docType")}
        options={DOCUMENT_TYPES.map((dt) => ({
          value: dt.value,
          label: t(dt.i18nKey),
          disabled: composer.documentTabsDisabled,
          testID: `composer-type-${dt.value}`,
        }))}
        testID="composer-type-control"
      />
    );
  }
  if (isLockedRegion(id)) return <LockedRegionInfo id={id} t={t} />;
  return null;
}

/**
 * One line item. For an AAM user (company.vatExempt) the ÁFA select is hidden
 * behind "Eltérés": the line keeps the vatCategory createEmptyLineItem gave it
 * (presentation only — nothing about the tax treatment changes).
 */
function LineEditor({ lineId, composer }: { lineId: string; composer: InvoiceComposerState }) {
  const { t, lineItems } = composer;
  const [deviate, setDeviate] = React.useState(false);
  const index = lineItems.findIndex((item) => item.id === lineId);
  if (index < 0) return null;
  const item = lineItems[index];
  const aam = composer.company?.vatExempt === true && !deviate;

  return (
    <Box className="gap-2" testID="composer-line-editor">
      {composer.company?.vatExempt ? (
        <Box className="flex-row items-center justify-between gap-2 rounded-control bg-neutral-wash px-3 py-2" testID="composer-aam-line">
          <Text className="flex-1 text-[13px] text-ink">{t("composer.pdf.aamLine")}</Text>
          {deviate ? null : (
            <Button variant="tertiary" size="sm" onPress={() => setDeviate(true)} testID="composer-aam-deviate">
              <ButtonText>{t("composer.pdf.aamDeviate")}</ButtonText>
            </Button>
          )}
        </Box>
      ) : null}
      <LineItemRow
        layout="stacked"
        index={index}
        item={item}
        currency={composer.currency}
        products={composer.products}
        canDelete={lineItems.length > 1}
        aam={aam}
        allowNegativeQuantity={composer.draftInvoice.documentType === "modify"}
        onChange={(patch) => composer.updateLineItem(item.id, patch)}
        onRemove={() => composer.removeLineItem(item.id)}
        onFillFromProduct={(product) =>
          composer.updateLineItem(item.id, {
            description: product.name,
            unitPrice: product.unitPrice,
            unit: product.unit ?? "db",
          })
        }
        t={t}
      />
    </Box>
  );
}
