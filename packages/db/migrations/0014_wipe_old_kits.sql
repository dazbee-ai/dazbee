-- Every brand kit and past ad goes, so each brand starts again from its next brand scan. Past ads' pictures leave the
-- library but stay drawable, as any deleted asset does, so a design or template that placed one still draws it. The
-- kit's logo picture stays in the library.
DELETE FROM "past_ads";--> statement-breakpoint
UPDATE "assets" SET "deleted_at" = now() WHERE 'past-ad' = ANY("tags") AND "deleted_at" IS NULL;--> statement-breakpoint
DELETE FROM "brand_kits";
