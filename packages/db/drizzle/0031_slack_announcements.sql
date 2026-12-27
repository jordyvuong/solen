CREATE TABLE "slack_gate_message" (
	"gate_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"ts" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "slack_connection" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "slack_connection" ADD COLUMN "last_error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "slack_gate_message" ADD CONSTRAINT "slack_gate_message_gate_id_gate_id_fk" FOREIGN KEY ("gate_id") REFERENCES "public"."gate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slack_gate_message" ADD CONSTRAINT "slack_gate_message_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;