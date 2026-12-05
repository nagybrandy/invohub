CREATE TABLE "bank_match_event" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"transaction_id" text NOT NULL,
	"match_id" text,
	"invoice_id" text,
	"action" text NOT NULL,
	"actor" text NOT NULL,
	"actor_user_id" text,
	"detail" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "applied_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "applied_currency" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "reasons" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "matcher_version" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "prev_invoice_status" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "prev_paid_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "prev_paid_at" timestamp;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "prev_payment_method" text;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "undone_at" timestamp;--> statement-breakpoint
ALTER TABLE "bank_match" ADD COLUMN "undone_by_user_id" text;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "status" text DEFAULT 'unmatched' NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "ignore_reason" text;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "ignored_at" timestamp;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "ignored_by_user_id" text;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "unallocated_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD COLUMN "hint" text;--> statement-breakpoint
ALTER TABLE "bank_match_event" ADD CONSTRAINT "bank_match_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_match_event" ADD CONSTRAINT "bank_match_event_transaction_id_bank_transaction_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."bank_transaction"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_match_event_tx_idx" ON "bank_match_event" USING btree ("user_id","transaction_id");--> statement-breakpoint
CREATE INDEX "bank_transaction_user_status_idx" ON "bank_transaction" USING btree ("user_id","status");