ALTER TABLE "assistant_conversation" ADD COLUMN "title_source" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_message" ADD COLUMN "ui" jsonb;