ALTER TABLE "assets" DROP CONSTRAINT "assets_brand_sha256";--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "board_id" text;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_brand_scope_sha256" ON "assets" USING btree ("brand_id","sha256") WHERE "assets"."project_id" is null and "assets"."design_id" is null and "assets"."board_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_project_scope_sha256" ON "assets" USING btree ("brand_id","project_id","sha256") WHERE "assets"."project_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_design_scope_sha256" ON "assets" USING btree ("brand_id","design_id","sha256") WHERE "assets"."design_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_board_scope_sha256" ON "assets" USING btree ("brand_id","board_id","sha256") WHERE "assets"."board_id" is not null;--> statement-breakpoint
CREATE INDEX "assets_project" ON "assets" USING btree ("workspace_id","brand_id","project_id");--> statement-breakpoint
CREATE INDEX "assets_design" ON "assets" USING btree ("workspace_id","brand_id","design_id");--> statement-breakpoint
CREATE INDEX "assets_board" ON "assets" USING btree ("workspace_id","brand_id","board_id");