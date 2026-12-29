CREATE TYPE "public"."webhook_event_type" AS ENUM('submission.created', 'submission.cancelled');--> statement-breakpoint
DROP INDEX "webhook_deliveries_submission_endpoint_idx";--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD COLUMN "event_type" "webhook_event_type" DEFAULT 'submission.created' NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD COLUMN "quota_blocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD COLUMN "send_cancellations" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_deliveries_submission_endpoint_event_idx" ON "webhook_deliveries" USING btree ("submission_id","endpoint_id","event_type");