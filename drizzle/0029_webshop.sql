CREATE TABLE "webshop_connection" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"platform" text NOT NULL,
	"name" text NOT NULL,
	"shop_url" text NOT NULL,
	"api_key_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"plugin_version" text,
	"last_seen_at" timestamp,
	"last_seen_mode" text,
	"last_order_at" timestamp,
	"last_auth_failure_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webshop_order_link" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"user_id" text NOT NULL,
	"external_order_id" text NOT NULL,
	"external_order_number" text,
	"invoice_id" text,
	"state" text NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"order_snapshot" jsonb,
	"order_total" numeric,
	"currency" text,
	"paid_at" timestamp,
	"refund_state" text DEFAULT 'none' NOT NULL,
	"refund_payload" jsonb,
	"last_error" text,
	"claimed_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webshop_pending_refund" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"external_order_id" text NOT NULL,
	"refund_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "scopes" text[];--> statement-breakpoint
ALTER TABLE "webshop_connection" ADD CONSTRAINT "webshop_connection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webshop_connection" ADD CONSTRAINT "webshop_connection_api_key_id_api_key_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_key"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webshop_order_link" ADD CONSTRAINT "webshop_order_link_connection_id_webshop_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."webshop_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webshop_order_link" ADD CONSTRAINT "webshop_order_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webshop_order_link" ADD CONSTRAINT "webshop_order_link_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webshop_pending_refund" ADD CONSTRAINT "webshop_pending_refund_connection_id_webshop_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."webshop_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webshop_connection_user_id_idx" ON "webshop_connection" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webshop_connection_api_key_id_uq" ON "webshop_connection" USING btree ("api_key_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webshop_order_link_connection_order_uq" ON "webshop_order_link" USING btree ("connection_id","external_order_id");--> statement-breakpoint
CREATE INDEX "webshop_order_link_user_state_idx" ON "webshop_order_link" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "webshop_order_link_invoice_id_idx" ON "webshop_order_link" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webshop_pending_refund_uq" ON "webshop_pending_refund" USING btree ("connection_id","external_order_id","refund_id");