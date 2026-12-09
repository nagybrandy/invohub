CREATE TABLE "company_directory_backfill_check" (
	"tax_number_base" text PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"checked_at" timestamp DEFAULT now() NOT NULL
);
