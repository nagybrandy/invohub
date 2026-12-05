// components/invoices/paper/InvoicePaper.tsx
// The invoice as an in-app "paper" (composer PDF view). It lays out the
// strings of buildDocumentContent() — the SAME content the PDF renderer
// (lib/invoices/paper/render-paper.ts) draws — so the paper and the PDF cannot
// disagree on a field or a value (InvoicePaper.test.tsx asserts it). It is one
// growing sheet: no page breaks. Pixel-exact pagination stays the job of the
// real PDF ("Pontos PDF megnyitása").
//
// `renderRegion` wraps the parts a user can click; without it the paper is
// read-only. Colours come from the user's template via paperPalette; the
// paper is white in dark mode, like the PDF.
import * as React from "react";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import type { RegionId } from "@/components/invoices/composer/composer-regions";
import { PAPER_DESIGN_WIDTH } from "@/components/invoices/composer/composer-view";
import type { DocumentContent } from "@/lib/invoices/document-content";
import { paperPalette } from "@/lib/invoices/paper/brand-color";
import { PAPER_INK } from "@/lib/invoices/paper/tokens";

export type RenderRegion = (id: RegionId, children: React.ReactNode) => React.ReactNode;

const identity: RenderRegion = (_id, children) => children;

/** The composer region a meta-strip cell belongs to, by the cell's printed label. */
function metaRegion(content: DocumentContent, label: string): RegionId | null {
  const l = content.labels;
  if (label === l.issueDate) return "issueDate";
  if (label === l.fulfillmentDate) return "fulfillmentDate";
  if (label === l.dueDate) return "dueDate";
  if (label === l.paymentMethod) return "paymentMethod";
  if (label === l.currency) return "currency";
  if (label === l.exchangeRate) return "exchangeRate";
  return null;
}

export type InvoicePaperProps = {
  content: DocumentContent;
  /** Composer line-item ids, aligned with content.rows (the region ids are `line:<id>`). */
  lineIds: string[];
  renderRegion?: RenderRegion;
  /** Zoom of the 560px paper; the layout box shrinks with it. Default 1. */
  scale?: number;
  /** Shown instead of an empty notes block (the region is still clickable). */
  emptyNotesLabel?: string;
  /** Shown in an empty description cell. */
  emptyLineLabel?: string;
  testID?: string;
};

export function InvoicePaper({
  content,
  lineIds,
  renderRegion = identity,
  scale = 1,
  emptyNotesLabel,
  emptyLineLabel,
  testID = "invoice-paper",
}: InvoicePaperProps) {
  const palette = paperPalette(content.template.accentColor);
  const [innerHeight, setInnerHeight] = React.useState<number | null>(null);
  const ink = { color: palette.ink };

  return (
    <Box
      testID={testID}
      accessibilityLabel={content.title}
      style={{ width: PAPER_DESIGN_WIDTH * scale, height: innerHeight ? innerHeight * scale : undefined }}
    >
      <Box
        className="bg-white"
        onLayout={(e) => setInnerHeight(e.nativeEvent.layout.height)}
        style={{
          width: PAPER_DESIGN_WIDTH,
          position: innerHeight ? "absolute" : "relative",
          transform: [{ scale }],
          transformOrigin: "0 0",
        }}
      >
        <Box className="gap-3 px-[34px] pb-5 pt-[34px]">
          {/* Header */}
          <Box className="flex-row items-start justify-between gap-4">
            {renderRegion(
              "seller",
              <Box className="min-w-0 flex-1 gap-0.5">
                {content.issuer ? (
                  <>
                    <Text className="text-[13px] font-bold" style={ink}>
                      {content.issuer.name}
                    </Text>
                    {content.issuer.address ? (
                      <Text className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
                        {content.issuer.address}
                      </Text>
                    ) : null}
                    {content.issuer.taxNumber ? (
                      <Text className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
                        {content.issuer.taxNumber}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </Box>
            )}
            <Box className="items-end gap-1">
              {renderRegion(
                "docType",
                <Box className="items-end gap-1">
                  <Text className="text-[18px] font-bold" style={ink}>
                    {content.title}
                  </Text>
                  {content.statusChip ? (
                    <Text
                      className="rounded px-1.5 py-0.5 text-[8px] font-bold"
                      style={{ backgroundColor: PAPER_INK.tagBackground, color: PAPER_INK.tagText }}
                    >
                      {content.statusChip}
                    </Text>
                  ) : null}
                </Box>
              )}
              {renderRegion(
                "number",
                <Text className="text-[10px]" style={{ color: PAPER_INK.body }}>
                  {content.number}
                </Text>
              )}
            </Box>
          </Box>

          {content.referenceText ? (
            <Text className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
              {content.referenceText}
            </Text>
          ) : null}

          {/* Meta strip */}
          <Box className="flex-row flex-wrap gap-y-1.5 rounded px-2.5 py-2" style={{ backgroundColor: palette.tint }}>
            {content.metaCells.map((cell) => {
              const id = metaRegion(content, cell.label);
              const body = (
                <Box className="min-w-[96px] pr-3">
                  <Text className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
                    {cell.label}
                  </Text>
                  <Text className="text-[10px] font-semibold" style={{ color: PAPER_INK.body }}>
                    {cell.value}
                  </Text>
                </Box>
              );
              return <React.Fragment key={cell.label}>{id ? renderRegion(id, body) : body}</React.Fragment>;
            })}
          </Box>

          {/* Parties */}
          <Box className="flex-row gap-3">
            {content.seller ? (
              <Box className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[8px] font-bold uppercase" style={ink}>
                  {content.seller.title}
                </Text>
                <Text className="text-[10px] font-semibold" style={{ color: PAPER_INK.body }}>
                  {content.seller.name}
                </Text>
                {content.seller.lines.map((line) => (
                  <Text key={line} className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
                    {line}
                  </Text>
                ))}
              </Box>
            ) : null}
            {renderRegion(
              "buyer",
              <Box className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[8px] font-bold uppercase" style={ink}>
                  {content.buyer.title}
                </Text>
                <Text className="text-[10px] font-semibold" style={{ color: PAPER_INK.body }}>
                  {content.buyer.name}
                </Text>
                {content.buyer.lines.map((line) => (
                  <Text key={line} className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
                    {line}
                  </Text>
                ))}
              </Box>
            )}
          </Box>

          {/* Items table */}
          <Box>
            <Box className="flex-row gap-1.5 px-1.5 py-1" style={{ backgroundColor: palette.ink }}>
              {content.columnLabels.map((label, index) => (
                <Text
                  key={label}
                  className={`text-[8px] font-bold ${index === 0 ? "flex-[3]" : "flex-1 text-right"}`}
                  style={{ color: PAPER_INK.white }}
                >
                  {label}
                </Text>
              ))}
            </Box>
            {content.rows.map((row, index) => {
              const id = lineIds[index];
              const cells = [row.quantity, row.unitPrice, row.net, row.vat, row.total];
              const body = (
                <Box className="flex-row gap-1.5 px-1.5 py-1.5" style={{ borderBottomWidth: 1, borderBottomColor: PAPER_INK.rowRule }}>
                  <Box className="flex-[3]">
                    <Text className="text-[9px]" style={{ color: PAPER_INK.body }}>
                      {row.description || emptyLineLabel || ""}
                    </Text>
                    {row.note ? (
                      <Text className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
                        {row.note}
                      </Text>
                    ) : null}
                  </Box>
                  {cells.map((cell, cellIndex) => (
                    <Text key={cellIndex} className="flex-1 text-right text-[9px]" style={{ color: PAPER_INK.body }}>
                      {cell}
                    </Text>
                  ))}
                </Box>
              );
              return <React.Fragment key={id ?? index}>{id ? renderRegion(`line:${id}`, body) : body}</React.Fragment>;
            })}
          </Box>

          {/* VAT summary + totals */}
          <Box className="flex-row items-start justify-between gap-4">
            <Box className="flex-1 gap-0.5">
              <Text className="text-[8px] font-bold uppercase" style={ink}>
                {content.vatSummary.caption}
              </Text>
              <Box className="flex-row gap-1">
                {content.vatSummary.header.map((h) => (
                  <Text key={h} className="flex-1 text-[8px]" style={{ color: PAPER_INK.secondary }}>
                    {h}
                  </Text>
                ))}
              </Box>
              {content.vatSummary.rows.map((row, rowIndex) => (
                <Box key={rowIndex} className="flex-row gap-1">
                  {row.map((cell, cellIndex) => (
                    <Text key={cellIndex} className="flex-1 text-[9px]" style={{ color: PAPER_INK.body }}>
                      {cell}
                    </Text>
                  ))}
                </Box>
              ))}
            </Box>
            <Box className="w-[190px] gap-0.5">
              {content.totalsRows.map((r) => (
                <Box key={r.label} className="flex-row justify-between">
                  <Text className="text-[9px]" style={{ color: PAPER_INK.totalsLabel }}>
                    {r.label}
                  </Text>
                  <Text className="text-[9px]" style={{ color: PAPER_INK.body }}>
                    {r.value}
                  </Text>
                </Box>
              ))}
              <Box className="mt-1 flex-row justify-between border-t pt-1" style={{ borderTopColor: palette.ink }}>
                <Text className="text-[10px] font-bold" style={{ color: PAPER_INK.grand }}>
                  {content.due.label}
                </Text>
                <Text className="text-[11px] font-bold" style={{ color: PAPER_INK.grand }}>
                  {content.due.value}
                </Text>
              </Box>
            </Box>
          </Box>

          {/* Payment strip */}
          {content.payment ? (
            <Box className="gap-1 rounded px-2.5 py-2" style={{ backgroundColor: palette.tint }}>
              <Text className="text-[8px] font-bold uppercase" style={ink}>
                {content.payment.caption}
              </Text>
              <Box className="flex-row flex-wrap gap-y-1">
                {content.payment.cells.map((cell) => {
                  const body = (
                    <Box className="min-w-[110px] pr-3">
                      <Text className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
                        {cell.label}
                      </Text>
                      <Text className="text-[10px] font-semibold" style={{ color: PAPER_INK.body }}>
                        {cell.value}
                      </Text>
                    </Box>
                  );
                  const id: RegionId | null =
                    cell.label === content.labels.bankAccount
                      ? "bankAccount"
                      : cell.label === content.labels.dueDate
                        ? "dueDate"
                        : null;
                  return <React.Fragment key={cell.label}>{id ? renderRegion(id, body) : body}</React.Fragment>;
                })}
              </Box>
            </Box>
          ) : null}

          {content.exemptionReasons.map((reason) => (
            <Text key={reason} className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
              {reason}
            </Text>
          ))}

          {/* Notes */}
          {renderRegion(
            "notes",
            content.notes ? (
              <Box className="gap-0.5">
                <Text className="text-[8px] font-bold uppercase" style={ink}>
                  {content.notesLabel}
                </Text>
                <Text className="text-[9px]" style={{ color: PAPER_INK.note }}>
                  {content.notes}
                </Text>
              </Box>
            ) : emptyNotesLabel ? (
              <Text className="text-[9px]" style={{ color: PAPER_INK.secondary }}>
                {emptyNotesLabel}
              </Text>
            ) : null
          )}

          {/* Footer */}
          {renderRegion(
            "footer",
            <Box className="flex-row justify-between border-t pt-2" style={{ borderTopColor: PAPER_INK.footerRule }}>
              <Text className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
                {content.footerText}
              </Text>
              <Text className="text-[8px]" style={{ color: PAPER_INK.secondary }}>
                {content.footerAttribution}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}
