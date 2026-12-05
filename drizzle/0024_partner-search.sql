CREATE TABLE "partner_search_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"viewer_user_id" text NOT NULL,
	"action" text NOT NULL,
	"query" text,
	"source" text,
	"target_tax_base" text,
	"result_counts" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_directory" ADD COLUMN "incorporation" text;--> statement-breakpoint
ALTER TABLE "partner_search_audit" ADD CONSTRAINT "partner_search_audit_viewer_user_id_user_id_fk" FOREIGN KEY ("viewer_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_search_audit_viewer_action_created_idx" ON "partner_search_audit" USING btree ("viewer_user_id","action","created_at");--> statement-breakpoint
CREATE INDEX "company_directory_incorporation_name_idx" ON "company_directory" USING btree ("incorporation","name");