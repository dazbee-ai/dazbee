ALTER TABLE "brand_kits" ADD COLUMN "profile" jsonb;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD COLUMN "unmatched_fonts" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
INSERT INTO "model_sellers" ("model", "seller", "position", "seller_model") VALUES
	('firecrawl-scrape-v2', 'firecrawl', 1, NULL),
	('scrapecreators-api', 'scrapecreators', 1, NULL);--> statement-breakpoint
INSERT INTO "ai_prices" ("seller", "model", "unit", "currency", "price_per_million", "fee") VALUES
	('firecrawl', 'firecrawl-scrape-v2', 'seller-credit', 'USD', 3800000000, 180000),
	('scrapecreators', 'scrapecreators-api', 'seller-credit', 'USD', 1880000000, 180000);
