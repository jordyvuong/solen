ALTER TABLE "meeting_action" ADD COLUMN "block_id" text;--> statement-breakpoint
ALTER TABLE "meeting_decision" ADD COLUMN "block_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_action_block_idx" ON "meeting_action" USING btree ("meeting_id","block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_decision_block_idx" ON "meeting_decision" USING btree ("meeting_id","block_id");