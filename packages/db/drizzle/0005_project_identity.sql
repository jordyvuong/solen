ALTER TABLE "project" ADD COLUMN "code" text;--> statement-breakpoint
-- Projects created before codes existed get PRJ1, PRJ2… in their organization, oldest first.
UPDATE "project" SET "code" = numbered."code" FROM (
	SELECT "id", 'PRJ' || row_number() OVER (PARTITION BY "organization_id" ORDER BY "created_at", "id") AS "code"
	FROM "project"
) AS numbered WHERE numbered."id" = "project"."id";--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "icon" text DEFAULT 'square' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "cover" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "template" text;--> statement-breakpoint
CREATE UNIQUE INDEX "project_organization_id_code_idx" ON "project" USING btree ("organization_id","code");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_code_check" CHECK ("project"."code" ~ '^[A-Z][A-Z0-9]{1,5}$');
