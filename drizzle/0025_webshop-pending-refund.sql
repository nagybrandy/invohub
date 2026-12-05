CREATE TABLE "webshop_pending_refund" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"external_order_id" text NOT NULL,
	"refund_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webshop_pending_refund" ADD CONSTRAINT "webshop_pending_refund_connection_id_webshop_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."webshop_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "webshop_pending_refund_uq" ON "webshop_pending_refund" USING btree ("connection_id","external_order_id","refund_id");