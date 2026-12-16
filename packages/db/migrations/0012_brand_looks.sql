ALTER TABLE "brand_kits" ADD COLUMN "looks" jsonb;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD COLUMN "set_aside" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "screen" jsonb;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "look_read" jsonb;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "lead_id" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "look_id" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "fit" real;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "days_running" integer;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "ad_format" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "caption" text;--> statement-breakpoint
ALTER TABLE "past_ads" ADD COLUMN "notes" text;