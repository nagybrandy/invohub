CREATE TABLE "company_directory_exclusion" (
	"tax_number_base" text PRIMARY KEY NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
