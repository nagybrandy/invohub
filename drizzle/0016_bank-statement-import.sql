CREATE TABLE "bank_match" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"transaction_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"confidence" text NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"decision" text DEFAULT 'pending' NOT NULL,
	"decided_by_user_id" text,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_statement_import" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"format" text NOT NULL,
	"bank" text,
	"file_name" text,
	"total_count" integer DEFAULT 0 NOT NULL,
	"new_count" integer DEFAULT 0 NOT NULL,
	"duplicate_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_transaction" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"import_id" text,
	"source" text DEFAULT 'file' NOT NULL,
	"dedupe_key" text NOT NULL,
	"booking_date" text NOT NULL,
	"value_date" text,
	"amount" numeric(18, 5) NOT NULL,
	"own_account" text DEFAULT '' NOT NULL,
	"currency" text NOT NULL,
	"counterparty_name" text,
	"counterparty_account" text,
	"remittance_unstructured" text,
	"remittance_structured" text,
	"bank_ref" text,
	"end_to_end_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_match" ADD CONSTRAINT "bank_match_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_match" ADD CONSTRAINT "bank_match_transaction_id_bank_transaction_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."bank_transaction"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_match" ADD CONSTRAINT "bank_match_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_match" ADD CONSTRAINT "bank_match_decided_by_user_id_user_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_import" ADD CONSTRAINT "bank_statement_import_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_import_id_bank_statement_import_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."bank_statement_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_match_user_idx" ON "bank_match" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_match_transaction_invoice_unique_idx" ON "bank_match" USING btree ("transaction_id","invoice_id");--> statement-breakpoint
CREATE INDEX "bank_statement_import_user_idx" ON "bank_statement_import" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bank_transaction_user_idx" ON "bank_transaction" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bank_transaction_import_idx" ON "bank_transaction" USING btree ("import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_transaction_user_dedupe_unique_idx" ON "bank_transaction" USING btree ("user_id","own_account","dedupe_key");