ALTER TABLE "client" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
CREATE INDEX "client_user_dedupe_key_idx" ON "client" USING btree ("user_id","dedupe_key");