ALTER TABLE "receipt" ADD COLUMN "storno_of_receipt_id" text;--> statement-breakpoint
ALTER TABLE "receipt" ADD COLUMN "cancelled_at" timestamp;--> statement-breakpoint
ALTER TABLE "receipt" ADD COLUMN "cancelled_by_receipt_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "receipt_storno_of_receipt_id_uidx" ON "receipt" USING btree ("storno_of_receipt_id");