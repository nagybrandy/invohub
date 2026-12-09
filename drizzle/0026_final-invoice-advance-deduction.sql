ALTER TABLE "company_directory_backfill_check" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "company_directory_exclusion" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "company_directory_backfill_check" CASCADE;--> statement-breakpoint
DROP TABLE "company_directory_exclusion" CASCADE;--> statement-breakpoint
ALTER TABLE "invoice_line_item" ADD COLUMN "advance_invoice_id" text;--> statement-breakpoint
ALTER TABLE "invoice_line_item" ADD COLUMN "advance_invoice_number" text;--> statement-breakpoint
ALTER TABLE "invoice_line_item" ADD COLUMN "advance_payment_date" text;--> statement-breakpoint
ALTER TABLE "invoice_line_item" ADD COLUMN "advance_exchange_rate" numeric(12, 6);--> statement-breakpoint
ALTER TABLE "invoice_line_item" ADD CONSTRAINT "invoice_line_item_advance_invoice_id_invoice_id_fk" FOREIGN KEY ("advance_invoice_id") REFERENCES "public"."invoice"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_line_item_advance_invoice_id_idx" ON "invoice_line_item" USING btree ("advance_invoice_id");