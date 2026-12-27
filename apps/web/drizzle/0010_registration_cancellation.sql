ALTER TABLE "forms" ADD COLUMN "occupied_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Deleted submissions still occupy places. Preserve counts and option order.
UPDATE forms SET occupied_count = accepted_count,
  option_seats = jsonb_set(option_seats, '{options}', (
    SELECT jsonb_agg(item || jsonb_build_object('occupiedCount', item->'acceptedCount') ORDER BY ord)
    FROM jsonb_array_elements(option_seats->'options') WITH ORDINALITY AS options(item, ord)
  ))
WHERE accepted_count > 0 OR option_seats IS NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "cancelled_by" uuid;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forms" ADD CONSTRAINT "forms_occupied_count_check" CHECK ("forms"."occupied_count" between 0 and "forms"."accepted_count");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_cancellation_check" CHECK (("submissions"."cancelled_at" is null) = ("submissions"."cancelled_by" is null));