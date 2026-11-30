CREATE TABLE "task_file" (
	"organization_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_file_task_id_file_id_pk" PRIMARY KEY("task_id","file_id")
);
--> statement-breakpoint
ALTER TABLE "phase_criterion" ADD COLUMN "evidence_file_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "task_file" ADD CONSTRAINT "task_file_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_file" ADD CONSTRAINT "task_file_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_file" ADD CONSTRAINT "task_file_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_file" ADD CONSTRAINT "task_file_file_id_project_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."project_file"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_file" ADD CONSTRAINT "task_file_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_file_file_id_idx" ON "task_file" USING btree ("file_id");--> statement-breakpoint
ALTER TABLE "phase_criterion" ADD CONSTRAINT "phase_criterion_evidence_file_id_project_file_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."project_file"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_folder_id_project_folder_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."project_folder"("id") ON DELETE set null ON UPDATE no action;