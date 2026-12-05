CREATE TABLE "board_journal" (
	"board_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"kind" text NOT NULL,
	"member" jsonb,
	"body" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_journal_board_id_entry_pk" PRIMARY KEY("board_id","entry"),
	CONSTRAINT "board_journal_kind" CHECK ("board_journal"."kind" in ('issued', 'accepted', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "board_journal_dead" (
	"board_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"kind" text NOT NULL,
	"member" jsonb,
	"body" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text NOT NULL,
	"buried_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_journal_dead_board_id_entry_pk" PRIMARY KEY("board_id","entry"),
	CONSTRAINT "board_journal_dead_kind" CHECK ("board_journal_dead"."kind" in ('issued', 'accepted', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "board_saves" (
	"board_id" text PRIMARY KEY NOT NULL,
	"sync_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"seq" bigint NOT NULL,
	"last_entry" bigint NOT NULL,
	"state" "bytea" NOT NULL,
	"tabs" jsonb NOT NULL,
	"next_tab_id" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "schema_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "board_journal" ADD CONSTRAINT "board_journal_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_journal_dead" ADD CONSTRAINT "board_journal_dead_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_saves" ADD CONSTRAINT "board_saves_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;