CREATE TABLE "online_payment" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"provider" text NOT NULL,
	"external_account_id" text NOT NULL,
	"external_id" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"paid_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_payment_account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"external_account_id" text NOT NULL,
	"charges_enabled" boolean DEFAULT false NOT NULL,
	"details_submitted" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "pay_token" text;--> statement-breakpoint
ALTER TABLE "online_payment" ADD CONSTRAINT "online_payment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment" ADD CONSTRAINT "online_payment_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_account" ADD CONSTRAINT "online_payment_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "online_payment_external_idx" ON "online_payment" USING btree ("provider","external_id");--> statement-breakpoint
CREATE INDEX "online_payment_invoice_idx" ON "online_payment" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "online_payment_account_user_provider_idx" ON "online_payment_account" USING btree ("user_id","provider");--> statement-breakpoint
CREATE UNIQUE INDEX "online_payment_account_external_idx" ON "online_payment_account" USING btree ("provider","external_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_pay_token_idx" ON "invoice" USING btree ("pay_token");