CREATE TABLE "ops_alert" (
	"id" text PRIMARY KEY NOT NULL,
	"cron" text NOT NULL,
	"alert_day" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ops_alert_cron_day_idx" ON "ops_alert" USING btree ("cron","alert_day");