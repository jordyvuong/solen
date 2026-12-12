ALTER TABLE "meeting" DROP COLUMN "started_at";--> statement-breakpoint
UPDATE "meeting" SET "status" = 'planned' WHERE "status" = 'in_progress';
