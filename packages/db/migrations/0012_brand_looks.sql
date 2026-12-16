ALTER TABLE "brand_kits" ADD COLUMN "looks" jsonb;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD COLUMN "set_aside" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "screen" jsonb;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "screen_job" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "full_read" jsonb;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "lead_id" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "look_id" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "fit" smallint;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "days_running" integer;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "ad_type" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "caption" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD CONSTRAINT "past_ads_lead_id_past_ads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."past_ads"("id") ON DELETE set null ON UPDATE no action;