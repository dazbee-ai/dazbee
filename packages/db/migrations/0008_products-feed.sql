ALTER TABLE "brand_kits" ADD COLUMN "products_feed_deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "feed_rows" ADD COLUMN "source_key" text;--> statement-breakpoint
ALTER TABLE "feed_rows" ADD COLUMN "source_photo" text;--> statement-breakpoint
ALTER TABLE "feed_rows" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "feeds" ADD COLUMN "from_scan" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "feeds" ADD COLUMN "removed_source_keys" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "feeds_one_scan_feed" ON "feeds" USING btree ("brand_id") WHERE "feeds"."from_scan";