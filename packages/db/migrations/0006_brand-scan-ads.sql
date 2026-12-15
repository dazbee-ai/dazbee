CREATE TABLE "past_ads" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"link" text,
	"started_at" timestamp with time zone,
	"read" jsonb,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "past_ads_source" UNIQUE("brand_id","source","source_id")
);
--> statement-breakpoint
ALTER TABLE "brand_kits" ADD COLUMN "accounts" jsonb;--> statement-breakpoint
ALTER TABLE "past_ads" ADD CONSTRAINT "past_ads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_ads" ADD CONSTRAINT "past_ads_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_ads" ADD CONSTRAINT "past_ads_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "past_ads_asset" ON "past_ads" USING btree ("asset_id");