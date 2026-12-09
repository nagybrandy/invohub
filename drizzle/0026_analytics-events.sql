CREATE TABLE "app_event" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"user_id" text,
	"account_id" text,
	"actor_id" text,
	"entity_id" text,
	"platform" text,
	"props" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_event_daily" (
	"day" date NOT NULL,
	"name" text NOT NULL,
	"platform" text DEFAULT '' NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "app_event_daily_day_name_platform_pk" PRIMARY KEY("day","name","platform")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "analytics_opt_out_at" timestamp;--> statement-breakpoint
CREATE INDEX "app_event_name_created_idx" ON "app_event" USING btree ("name","created_at");--> statement-breakpoint
CREATE INDEX "app_event_user_created_idx" ON "app_event" USING btree ("user_id","created_at");