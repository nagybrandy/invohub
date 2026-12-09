CREATE TABLE "admin_step_up" (
	"session_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"code_hash" text,
	"code_sent_at" timestamp,
	"code_expires_at" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified_until" timestamp
);
--> statement-breakpoint
ALTER TABLE "admin_step_up" ADD CONSTRAINT "admin_step_up_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_step_up" ADD CONSTRAINT "admin_step_up_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;