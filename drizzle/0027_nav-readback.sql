ALTER TABLE "company_directory_backfill_check" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "company_directory_exclusion" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "company_directory_backfill_check" CASCADE;--> statement-breakpoint
DROP TABLE "company_directory_exclusion" CASCADE;--> statement-breakpoint
DROP INDEX "receipt_storno_of_receipt_id_uidx";--> statement-breakpoint
ALTER TABLE "nav_submission" ADD COLUMN "readback_status" text;--> statement-breakpoint
ALTER TABLE "nav_submission" ADD COLUMN "readback_diff" text;--> statement-breakpoint
ALTER TABLE "nav_submission" ADD COLUMN "readback_at" timestamp;--> statement-breakpoint
ALTER TABLE "receipt" DROP COLUMN "storno_of_receipt_id";--> statement-breakpoint
ALTER TABLE "receipt" DROP COLUMN "cancelled_at";--> statement-breakpoint
ALTER TABLE "receipt" DROP COLUMN "cancelled_by_receipt_id";