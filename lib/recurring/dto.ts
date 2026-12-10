// lib/recurring/dto.ts
// What the recurring-invoice API returns: the template row without the owner id,
// plus the period dates of its `missed` runs (ascending).
import type { recurringInvoiceTemplate } from "@/db/schema";

export type RecurringTemplateRow = typeof recurringInvoiceTemplate.$inferSelect;

export type RecurringTemplateDto = Omit<RecurringTemplateRow, "userId"> & { missedPeriods: string[] };

export function toTemplateDto(row: RecurringTemplateRow, missedPeriods: string[] = []): RecurringTemplateDto {
  const { userId: _userId, ...rest } = row;
  return { ...rest, missedPeriods: [...missedPeriods].sort() };
}
