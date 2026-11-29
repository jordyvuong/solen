-- Reservations become tasks to lift (cahier des charges, ADR 0005): labelled
-- "Réserve", in the phase they were attached to, done if they were lifted.
INSERT INTO "task" ("organization_id", "project_id", "number", "phase_id", "title", "status", "labels", "rank", "source_gate_id", "created_by", "completed_at", "created_at")
SELECT r."organization_id", r."project_id",
	p."task_counter" + row_number() OVER (PARTITION BY r."project_id" ORDER BY r."created_at", r."id"),
	r."phase_id", r."label",
	CASE WHEN r."lifted_at" IS NULL THEN 'todo' ELSE 'done' END,
	ARRAY['Réserve'],
	row_number() OVER (PARTITION BY r."project_id" ORDER BY r."created_at", r."id"),
	r."gate_id", r."created_by", r."lifted_at", r."created_at"
FROM "reservation" r
JOIN "project" p ON p."id" = r."project_id";--> statement-breakpoint
UPDATE "project" SET "task_counter" = "task_counter" + counted."total"
FROM (SELECT "project_id", count(*)::int AS "total" FROM "reservation" GROUP BY "project_id") AS counted
WHERE counted."project_id" = "project"."id";--> statement-breakpoint
DROP TABLE "reservation" CASCADE;
