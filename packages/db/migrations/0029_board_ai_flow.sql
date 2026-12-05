CREATE TABLE "ai_board_refines" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"take_id" text NOT NULL,
	"message" text NOT NULL,
	"marks_key" text,
	"summary" text,
	"result_asset_id" text,
	"job_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_board_takes" (
	"board_id" text NOT NULL,
	"take_id" text NOT NULL,
	"brief_id" text,
	"job_id" text NOT NULL,
	"call_index" integer NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"asset_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_board_takes_board_id_take_id_pk" PRIMARY KEY("board_id","take_id")
);
--> statement-breakpoint
ALTER TABLE "ai_briefs" ALTER COLUMN "design_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_briefs" ADD COLUMN "board_id" text;--> statement-breakpoint
ALTER TABLE "ai_board_refines" ADD CONSTRAINT "ai_board_refines_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_refines" ADD CONSTRAINT "ai_board_refines_result_asset_id_assets_id_fk" FOREIGN KEY ("result_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_brief_id_ai_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."ai_briefs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_board_refines_take" ON "ai_board_refines" USING btree ("board_id","take_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_board_takes_job" ON "ai_board_takes" USING btree ("job_id");--> statement-breakpoint
ALTER TABLE "ai_briefs" ADD CONSTRAINT "ai_briefs_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_briefs_board" ON "ai_briefs" USING btree ("board_id");--> statement-breakpoint
ALTER TABLE "ai_briefs" ADD CONSTRAINT "ai_briefs_owner" CHECK (("ai_briefs"."design_id" is not null) <> ("ai_briefs"."board_id" is not null));