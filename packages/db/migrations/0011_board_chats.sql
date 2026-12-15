CREATE TABLE "board_chat_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"chat_id" text NOT NULL,
	"role" text NOT NULL,
	"author_id" text,
	"author_name" text,
	"text" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_chat_messages_role" CHECK ("board_chat_messages"."role" in ('user', 'assistant', 'log'))
);
--> statement-breakpoint
CREATE TABLE "board_chats" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"board_id" text NOT NULL,
	"title" text DEFAULT 'New chat' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_chat_messages" ADD CONSTRAINT "board_chat_messages_chat_id_board_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."board_chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_messages" ADD CONSTRAINT "board_chat_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chats" ADD CONSTRAINT "board_chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chats" ADD CONSTRAINT "board_chats_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chats" ADD CONSTRAINT "board_chats_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chats" ADD CONSTRAINT "board_chats_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_chat_messages_chat_created" ON "board_chat_messages" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "board_chats_board_updated" ON "board_chats" USING btree ("board_id","updated_at");