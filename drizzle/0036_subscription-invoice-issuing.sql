ALTER TABLE "subscription_invoice_job" ADD COLUMN "issuer_user_id" text;--> statement-breakpoint
ALTER TABLE "subscription_invoice_job" ADD COLUMN "invoice_id" text;--> statement-breakpoint
ALTER TABLE "subscription_invoice_job" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "subscription_invoice_job" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_invoice_job" ADD COLUMN "updated_at" timestamp;--> statement-breakpoint
ALTER TABLE "subscription_invoice_job" ADD COLUMN "issued_at" timestamp;--> statement-breakpoint
CREATE INDEX "subscription_invoice_job_status_idx" ON "subscription_invoice_job" USING btree ("status");