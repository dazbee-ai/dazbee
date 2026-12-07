CREATE TABLE "agent_accesses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_ids" jsonb,
	"writes" boolean NOT NULL,
	"client_id" text,
	"client_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "agent_authorizations" (
	"hash" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"state" text,
	"code_challenge" text NOT NULL,
	"user_id" text,
	"workspace_id" text,
	"brand_ids" jsonb,
	"writes" boolean,
	"expires_at" timestamp with time zone NOT NULL,
	"access_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_authorizations_kind" CHECK ("agent_authorizations"."kind" in ('request', 'code'))
);
--> statement-breakpoint
CREATE TABLE "agent_clients" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"redirect_uris" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_tokens" (
	"hash" text PRIMARY KEY NOT NULL,
	"access_id" text NOT NULL,
	"kind" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"swapped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_tokens_kind" CHECK ("agent_tokens"."kind" in ('access', 'refresh'))
);
--> statement-breakpoint
CREATE TABLE "upload_links" (
	"hash" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_id" text,
	"content_type" text NOT NULL,
	"name" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "ai_briefs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"design_id" text,
	"board_id" text,
	"section_id" text NOT NULL,
	"words" text NOT NULL,
	"picture_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"reference_key" text,
	"logo_key" text,
	"liked_key" text,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"mode" text NOT NULL,
	"plan" jsonb,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_briefs_owner" CHECK (("ai_briefs"."design_id" is not null) <> ("ai_briefs"."board_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"call_index" integer NOT NULL,
	"try" integer NOT NULL,
	"attempt" integer NOT NULL,
	"feature" text NOT NULL,
	"function" text NOT NULL,
	"preset" text NOT NULL,
	"kind" text NOT NULL,
	"settings" jsonb,
	"prompt_hash" text,
	"model" text NOT NULL,
	"seller" text NOT NULL,
	"state" text DEFAULT 'running' NOT NULL,
	"seller_request_id" text,
	"usage" jsonb,
	"currency" text,
	"seller_cost" bigint,
	"reported_cost" bigint,
	"real_cost" bigint,
	"charge_cost" bigint,
	"error" text,
	"timing" jsonb,
	"charged_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ai_daily_checks" (
	"seller" text NOT NULL,
	"day" text NOT NULL,
	"currency" text NOT NULL,
	"our_cost" bigint NOT NULL,
	"seller_cost" bigint,
	"outside_calls" bigint,
	"state" text NOT NULL,
	"source" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_daily_checks_seller_day_pk" PRIMARY KEY("seller","day")
);
--> statement-breakpoint
CREATE TABLE "ai_frames" (
	"design_id" text NOT NULL,
	"frame_id" text NOT NULL,
	"brief_id" text,
	"job_id" text NOT NULL,
	"call_index" integer NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"asset_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_frames_design_id_frame_id_pk" PRIMARY KEY("design_id","frame_id")
);
--> statement-breakpoint
CREATE TABLE "ai_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source" text NOT NULL,
	"amount" bigint NOT NULL,
	"usage_rate" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"given_by" text,
	"note" text DEFAULT '' NOT NULL,
	"layer_size" integer DEFAULT 512 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_grants_amount" CHECK ("ai_grants"."amount" >= 0),
	CONSTRAINT "ai_grants_usage_rate" CHECK ("ai_grants"."usage_rate" > 0),
	CONSTRAINT "ai_grants_layer_size" CHECK ("ai_grants"."layer_size" in (512, 1024))
);
--> statement-breakpoint
CREATE TABLE "ai_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"member_id" text NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"input" jsonb NOT NULL,
	"output" jsonb,
	"queue" text,
	"queue_job_id" text,
	"call_outputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"mode" text,
	"presets" jsonb,
	"finish_holder" text,
	"finish_until" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ai_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"grant_id" text NOT NULL,
	"job_id" text NOT NULL,
	"call_id" text,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_picks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"function" text NOT NULL,
	"mode" text DEFAULT '' NOT NULL,
	"preset" text NOT NULL,
	"set_by" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_prices" (
	"seller" text NOT NULL,
	"model" text NOT NULL,
	"unit" text NOT NULL,
	"currency" text NOT NULL,
	"price_per_million" bigint NOT NULL,
	"fee" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_prices_seller_model_unit_pk" PRIMARY KEY("seller","model","unit")
);
--> statement-breakpoint
CREATE TABLE "ai_refines" (
	"id" text PRIMARY KEY NOT NULL,
	"design_id" text NOT NULL,
	"frame_id" text NOT NULL,
	"message" text NOT NULL,
	"marks_key" text,
	"summary" text,
	"result_asset_id" text,
	"job_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_seller_files" (
	"id" text PRIMARY KEY NOT NULL,
	"seller" text NOT NULL,
	"name" text NOT NULL,
	"uploaded_by" text NOT NULL,
	"currency" text NOT NULL,
	"days" jsonb NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"usage_rate" bigint NOT NULL,
	"spending_stop" bigint NOT NULL,
	"job_limit" integer NOT NULL,
	"layer_split_512" bigint NOT NULL,
	"layer_split_1024" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_settings_one_row" CHECK ("ai_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "currency_rates" (
	"currency" text PRIMARY KEY NOT NULL,
	"rate" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_sellers" (
	"model" text NOT NULL,
	"seller" text NOT NULL,
	"position" integer NOT NULL,
	"seller_model" text,
	CONSTRAINT "model_sellers_model_seller_pk" PRIMARY KEY("model","seller")
);
--> statement-breakpoint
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
CREATE TABLE "access_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"company" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invited_at" timestamp with time zone,
	CONSTRAINT "access_requests_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"project_id" text,
	"design_id" text,
	"board_id" text,
	"sha256" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "assets_single_scope" CHECK (num_nonnulls("assets"."project_id", "assets"."design_id", "assets"."board_id") <= 1)
);
--> statement-breakpoint
CREATE TABLE "boards" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"project_id" text,
	"name" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_kits" (
	"brand_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"colors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fonts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"logo_asset_id" text,
	"voice" text DEFAULT '' NOT NULL,
	"text_styles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_id_workspace" UNIQUE("id","workspace_id")
);
--> statement-breakpoint
CREATE TABLE "dazbee_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"invited_by" text,
	"provider_invite_id" text,
	"link" text,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design_journal" (
	"design_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"kind" text NOT NULL,
	"member" jsonb,
	"body" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_journal_design_id_entry_pk" PRIMARY KEY("design_id","entry"),
	CONSTRAINT "design_journal_kind" CHECK ("design_journal"."kind" in ('issued', 'accepted', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "design_journal_dead" (
	"design_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"kind" text NOT NULL,
	"member" jsonb,
	"body" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_journal_dead_design_id_entry_pk" PRIMARY KEY("design_id","entry")
);
--> statement-breakpoint
CREATE TABLE "design_saves" (
	"design_id" text PRIMARY KEY NOT NULL,
	"sync_id" text NOT NULL,
	"entry" bigint NOT NULL,
	"seq" bigint NOT NULL,
	"last_entry" bigint NOT NULL,
	"state" "bytea" NOT NULL,
	"placed" jsonb NOT NULL,
	"tabs" jsonb NOT NULL,
	"next_tab_id" integer NOT NULL,
	"versioned_seq" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"design_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"saved_by" text,
	"sync_id" text NOT NULL,
	"seq" bigint NOT NULL,
	"schema_version" integer NOT NULL,
	"state" "bytea" NOT NULL,
	"thumbnail" "bytea",
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_versions_kind" CHECK ("design_versions"."kind" in ('named', 'auto', 'beforeRestore', 'beforeAgent'))
);
--> statement-breakpoint
CREATE TABLE "designs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"project_id" text,
	"source_board_id" text,
	"source_take_id" text,
	"name" text NOT NULL,
	"schema_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "font_faces" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"brand_id" text,
	"source" text NOT NULL,
	"family" text NOT NULL,
	"weight" integer NOT NULL,
	"weight_min" integer,
	"weight_max" integer,
	"style" text NOT NULL,
	"category" text,
	"sha256" text NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "font_faces_face" UNIQUE NULLS NOT DISTINCT("workspace_id","brand_id","family","weight","style"),
	CONSTRAINT "font_faces_weights" CHECK (("font_faces"."weight_min" is null and "font_faces"."weight_max" is null) or ("font_faces"."weight_min" <= "font_faces"."weight" and "font_faces"."weight" <= "font_faces"."weight_max" and "font_faces"."weight_min" < "font_faces"."weight_max")),
	CONSTRAINT "font_faces_scope" CHECK (("font_faces"."source" = 'google' and "font_faces"."workspace_id" is null and "font_faces"."brand_id" is null) or ("font_faces"."source" = 'upload' and "font_faces"."workspace_id" is not null and "font_faces"."brand_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"brand_ids" jsonb,
	"invited_by" text,
	"provider_invite_id" text,
	"link" text,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_brands" (
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"brand_id" text NOT NULL,
	CONSTRAINT "membership_brands_workspace_id_user_id_brand_id_pk" PRIMARY KEY("workspace_id","user_id","brand_id")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"limited" boolean DEFAULT false NOT NULL,
	CONSTRAINT "memberships_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "memberships_limited_role" CHECK (not "memberships"."limited" or "memberships"."role" in ('editor', 'reviewer'))
);
--> statement-breakpoint
CREATE TABLE "pending_deletions" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_deletions_kind" CHECK ("pending_deletions"."kind" in ('storage-folder', 'workos-organization', 'workos-user', 'workos-invitation'))
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"name" text NOT NULL,
	"brief" text DEFAULT '' NOT NULL,
	"attachment_asset_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "templates" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"brand_id" text,
	"from_brand_id" text NOT NULL,
	"name" text NOT NULL,
	"content" jsonb NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"workos_user_id" text NOT NULL,
	"email" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"notification_prefs" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_workos_user_id_unique" UNIQUE("workos_user_id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"workos_organization_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_workos_organization_id_unique" UNIQUE("workos_organization_id")
);
--> statement-breakpoint
ALTER TABLE "agent_accesses" ADD CONSTRAINT "agent_accesses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_accesses" ADD CONSTRAINT "agent_accesses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_accesses" ADD CONSTRAINT "agent_accesses_client_id_agent_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."agent_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_authorizations" ADD CONSTRAINT "agent_authorizations_client_id_agent_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."agent_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_authorizations" ADD CONSTRAINT "agent_authorizations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_authorizations" ADD CONSTRAINT "agent_authorizations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_authorizations" ADD CONSTRAINT "agent_authorizations_access_id_agent_accesses_id_fk" FOREIGN KEY ("access_id") REFERENCES "public"."agent_accesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD CONSTRAINT "agent_tokens_access_id_agent_accesses_id_fk" FOREIGN KEY ("access_id") REFERENCES "public"."agent_accesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_links" ADD CONSTRAINT "upload_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_links" ADD CONSTRAINT "upload_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_links" ADD CONSTRAINT "upload_links_access_id_agent_accesses_id_fk" FOREIGN KEY ("access_id") REFERENCES "public"."agent_accesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_links" ADD CONSTRAINT "upload_links_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_refines" ADD CONSTRAINT "ai_board_refines_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_refines" ADD CONSTRAINT "ai_board_refines_result_asset_id_assets_id_fk" FOREIGN KEY ("result_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_brief_id_ai_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."ai_briefs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_board_takes" ADD CONSTRAINT "ai_board_takes_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_briefs" ADD CONSTRAINT "ai_briefs_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_briefs" ADD CONSTRAINT "ai_briefs_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_frames" ADD CONSTRAINT "ai_frames_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_frames" ADD CONSTRAINT "ai_frames_brief_id_ai_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."ai_briefs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_frames" ADD CONSTRAINT "ai_frames_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_refines" ADD CONSTRAINT "ai_refines_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_refines" ADD CONSTRAINT "ai_refines_result_asset_id_assets_id_fk" FOREIGN KEY ("result_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_journal" ADD CONSTRAINT "board_journal_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_journal_dead" ADD CONSTRAINT "board_journal_dead_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_saves" ADD CONSTRAINT "board_saves_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_logo_asset_id_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dazbee_invites" ADD CONSTRAINT "dazbee_invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_journal" ADD CONSTRAINT "design_journal_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_journal_dead" ADD CONSTRAINT "design_journal_dead_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_saves" ADD CONSTRAINT "design_saves_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_versions" ADD CONSTRAINT "design_versions_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_versions" ADD CONSTRAINT "design_versions_saved_by_users_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_source_board_id_boards_id_fk" FOREIGN KEY ("source_board_id") REFERENCES "public"."boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "font_faces" ADD CONSTRAINT "font_faces_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "font_faces" ADD CONSTRAINT "font_faces_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_brands" ADD CONSTRAINT "membership_brands_membership" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."memberships"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_brands" ADD CONSTRAINT "membership_brands_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_brand_in_workspace" FOREIGN KEY ("brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_from_brand_in_workspace" FOREIGN KEY ("from_brand_id","workspace_id") REFERENCES "public"."brands"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_accesses_member" ON "agent_accesses" USING btree ("workspace_id","user_id");--> statement-breakpoint
CREATE INDEX "agent_authorizations_expires" ON "agent_authorizations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "agent_tokens_access" ON "agent_tokens" USING btree ("access_id");--> statement-breakpoint
CREATE INDEX "upload_links_expires" ON "upload_links" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ai_board_refines_take" ON "ai_board_refines" USING btree ("board_id","take_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_board_takes_job" ON "ai_board_takes" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "ai_briefs_design" ON "ai_briefs" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "ai_briefs_board" ON "ai_briefs" USING btree ("board_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calls_try" ON "ai_calls" USING btree ("job_id","call_index","try");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calls_one_charge" ON "ai_calls" USING btree ("job_id","call_index") WHERE "ai_calls"."charged_at" is not null;--> statement-breakpoint
CREATE INDEX "ai_calls_started" ON "ai_calls" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "ai_calls_seller" ON "ai_calls" USING btree ("seller","started_at");--> statement-breakpoint
CREATE INDEX "ai_calls_preset" ON "ai_calls" USING btree ("function","preset","ended_at");--> statement-breakpoint
CREATE INDEX "ai_frames_job" ON "ai_frames" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "ai_grants_workspace" ON "ai_grants" USING btree ("workspace_id","expires_at");--> statement-breakpoint
CREATE INDEX "ai_jobs_workspace" ON "ai_jobs" USING btree ("workspace_id","state");--> statement-breakpoint
CREATE INDEX "ai_jobs_member" ON "ai_jobs" USING btree ("member_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_ledger_grant" ON "ai_ledger" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "ai_ledger_job" ON "ai_ledger" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_ledger_one_charge" ON "ai_ledger" USING btree ("call_id","grant_id") WHERE "ai_ledger"."kind" = 'charge';--> statement-breakpoint
CREATE INDEX "ai_picks_function" ON "ai_picks" USING btree ("function","mode","id");--> statement-breakpoint
CREATE INDEX "ai_refines_frame" ON "ai_refines" USING btree ("design_id","frame_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_seller_files_seller" ON "ai_seller_files" USING btree ("seller","uploaded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "model_sellers_position" ON "model_sellers" USING btree ("model","position");--> statement-breakpoint
CREATE UNIQUE INDEX "assets_brand_scope_sha256" ON "assets" USING btree ("brand_id","sha256") WHERE "assets"."project_id" is null and "assets"."design_id" is null and "assets"."board_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_project_scope_sha256" ON "assets" USING btree ("brand_id","project_id","sha256") WHERE "assets"."project_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_design_scope_sha256" ON "assets" USING btree ("brand_id","design_id","sha256") WHERE "assets"."design_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_board_scope_sha256" ON "assets" USING btree ("brand_id","board_id","sha256") WHERE "assets"."board_id" is not null;--> statement-breakpoint
CREATE INDEX "assets_project" ON "assets" USING btree ("workspace_id","brand_id","project_id");--> statement-breakpoint
CREATE INDEX "assets_design" ON "assets" USING btree ("workspace_id","brand_id","design_id");--> statement-breakpoint
CREATE INDEX "assets_board" ON "assets" USING btree ("workspace_id","brand_id","board_id");--> statement-breakpoint
CREATE INDEX "assets_project_fk" ON "assets" USING btree ("project_id") WHERE "assets"."project_id" is not null;--> statement-breakpoint
CREATE INDEX "assets_design_fk" ON "assets" USING btree ("design_id") WHERE "assets"."design_id" is not null;--> statement-breakpoint
CREATE INDEX "assets_board_fk" ON "assets" USING btree ("board_id") WHERE "assets"."board_id" is not null;--> statement-breakpoint
CREATE INDEX "boards_workspace_brand" ON "boards" USING btree ("workspace_id","brand_id");--> statement-breakpoint
CREATE UNIQUE INDEX "boards_one_per_project" ON "boards" USING btree ("project_id") WHERE "boards"."project_id" is not null;--> statement-breakpoint
CREATE INDEX "brands_workspace" ON "brands" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "dazbee_invites_email" ON "dazbee_invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "design_versions_design_taken" ON "design_versions" USING btree ("design_id","taken_at");--> statement-breakpoint
CREATE INDEX "designs_workspace_brand" ON "designs" USING btree ("workspace_id","brand_id");--> statement-breakpoint
CREATE INDEX "designs_project" ON "designs" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "designs_source_board" ON "designs" USING btree ("source_board_id") WHERE "designs"."source_board_id" is not null;--> statement-breakpoint
CREATE INDEX "font_faces_brand" ON "font_faces" USING btree ("workspace_id","brand_id");--> statement-breakpoint
CREATE INDEX "invites_workspace_email" ON "invites" USING btree ("workspace_id","email");--> statement-breakpoint
CREATE INDEX "invites_email" ON "invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "memberships_user" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_one_owner" ON "memberships" USING btree ("workspace_id") WHERE "memberships"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "projects_workspace_brand" ON "projects" USING btree ("workspace_id","brand_id");--> statement-breakpoint
CREATE INDEX "templates_workspace" ON "templates" USING btree ("workspace_id");
--> statement-breakpoint
CREATE FUNCTION "ai_ledger_add_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'ai_ledger rows are only ever added';
END
$$;--> statement-breakpoint
CREATE TRIGGER "ai_ledger_add_only" BEFORE UPDATE OR DELETE ON "ai_ledger" FOR EACH ROW EXECUTE FUNCTION "ai_ledger_add_only"();--> statement-breakpoint
INSERT INTO "ai_settings" ("id", "usage_rate", "spending_stop", "job_limit", "layer_split_512", "layer_split_1024")
VALUES (1, 1000000, 2000000000, 3, 3500000, 6000000);--> statement-breakpoint
INSERT INTO "currency_rates" ("currency", "rate") VALUES ('INR', 1000000), ('USD', 96310000);--> statement-breakpoint
INSERT INTO "model_sellers" ("model", "seller", "position", "seller_model") VALUES
	('gpt-6-luna', 'openai', 1, NULL),
	('gpt-6-luna', 'zenmux', 2, 'openai/gpt-6-luna'),
	('gpt-6-luna', 'openrouter', 3, 'openai/gpt-6-luna'),
	('gpt-6.1-terra', 'openai', 1, NULL),
	('gpt-6.1-terra', 'zenmux', 2, 'openai/gpt-6.1-terra'),
	('gpt-6.1-terra', 'openrouter', 3, 'openai/gpt-6.1-terra'),
	('gpt-6.2-sol', 'openai', 1, NULL),
	('gpt-6.2-sol', 'zenmux', 2, 'openai/gpt-6.2-sol'),
	('gpt-6.2-sol', 'openrouter', 3, 'openai/gpt-6.2-sol'),
	('gpt-image-2.5-sunburst', 'openai', 1, NULL),
	('gpt-image-2.5-sunburst', 'zenmux', 2, 'openai/gpt-image-2.5-sunburst'),
	('ming-image-0.1-design-layer', 'modal', 1, NULL),
	('muse-image-1.0', 'meta', 1, NULL),
	('muse-image-1.0', 'zenmux', 2, 'meta/muse-image-1.0'),
	('muse-image-1.0', 'openrouter', 3, 'meta/muse-image'),
	('seedream-5.5', 'zenmux', 1, 'bytedance/doubao-seedream-5.5'),
	('seedream-5.5', 'openrouter', 2, 'bytedance-seed/seedream-5-5'),
	('seedream-5.5', 'pixazo', 3, 'seedream-5-5');--> statement-breakpoint
INSERT INTO "ai_prices" ("seller", "model", "unit", "currency", "price_per_million", "fee") VALUES
	('meta', 'muse-image-1.0', 'picture', 'INR', 930000000000, 180000),
	('modal', 'ming-image-0.1-design-layer', 'cpu-core-second', 'USD', 13100000, 0),
	('modal', 'ming-image-0.1-design-layer', 'gpu-second', 'USD', 1097000000, 0),
	('modal', 'ming-image-0.1-design-layer', 'memory-gib-second', 'USD', 2220000, 0),
	('openai', 'gpt-6-luna', 'cache-write-input-token', 'USD', 125000, 180000),
	('openai', 'gpt-6-luna', 'cached-input-token', 'USD', 10000, 180000),
	('openai', 'gpt-6-luna', 'fast-cache-write-input-token', 'USD', 250000, 180000),
	('openai', 'gpt-6-luna', 'fast-cached-input-token', 'USD', 20000, 180000),
	('openai', 'gpt-6-luna', 'fast-input-token', 'USD', 200000, 180000),
	('openai', 'gpt-6-luna', 'fast-output-token', 'USD', 1000000, 180000),
	('openai', 'gpt-6-luna', 'input-token', 'USD', 100000, 180000),
	('openai', 'gpt-6-luna', 'output-token', 'USD', 500000, 180000),
	('openai', 'gpt-6.1-terra', 'cache-write-input-token', 'USD', 1250000, 180000),
	('openai', 'gpt-6.1-terra', 'cached-input-token', 'USD', 50000, 180000),
	('openai', 'gpt-6.1-terra', 'fast-cache-write-input-token', 'USD', 2500000, 180000),
	('openai', 'gpt-6.1-terra', 'fast-cached-input-token', 'USD', 100000, 180000),
	('openai', 'gpt-6.1-terra', 'fast-input-token', 'USD', 2000000, 180000),
	('openai', 'gpt-6.1-terra', 'fast-output-token', 'USD', 10000000, 180000),
	('openai', 'gpt-6.1-terra', 'input-token', 'USD', 1000000, 180000),
	('openai', 'gpt-6.1-terra', 'output-token', 'USD', 5000000, 180000),
	('openai', 'gpt-6.2-sol', 'cache-write-input-token', 'USD', 2500000, 180000),
	('openai', 'gpt-6.2-sol', 'cached-input-token', 'USD', 100000, 180000),
	('openai', 'gpt-6.2-sol', 'fast-cache-write-input-token', 'USD', 5000000, 180000),
	('openai', 'gpt-6.2-sol', 'fast-cached-input-token', 'USD', 200000, 180000),
	('openai', 'gpt-6.2-sol', 'fast-input-token', 'USD', 4000000, 180000),
	('openai', 'gpt-6.2-sol', 'fast-output-token', 'USD', 20000000, 180000),
	('openai', 'gpt-6.2-sol', 'input-token', 'USD', 2000000, 180000),
	('openai', 'gpt-6.2-sol', 'output-token', 'USD', 10000000, 180000),
	('openai', 'gpt-image-2.5-sunburst', 'image-input-token', 'USD', 8000000, 180000),
	('openai', 'gpt-image-2.5-sunburst', 'image-output-token', 'USD', 30000000, 180000),
	('openai', 'gpt-image-2.5-sunburst', 'input-token', 'USD', 5000000, 180000),
	('openrouter', 'gpt-6-luna', 'cached-input-token', 'USD', 10000, 244900),
	('openrouter', 'gpt-6-luna', 'input-token', 'USD', 100000, 244900),
	('openrouter', 'gpt-6-luna', 'output-token', 'USD', 500000, 244900),
	('openrouter', 'gpt-6.1-terra', 'cached-input-token', 'USD', 50000, 244900),
	('openrouter', 'gpt-6.1-terra', 'input-token', 'USD', 1000000, 244900),
	('openrouter', 'gpt-6.1-terra', 'output-token', 'USD', 5000000, 244900),
	('openrouter', 'gpt-6.2-sol', 'cached-input-token', 'USD', 100000, 244900),
	('openrouter', 'gpt-6.2-sol', 'input-token', 'USD', 2000000, 244900),
	('openrouter', 'gpt-6.2-sol', 'output-token', 'USD', 10000000, 244900),
	('openrouter', 'seedream-5.5', 'picture', 'USD', 20000000000, 244900),
	('openrouter', 'seedream-5.5', 'reference-picture', 'USD', 8000000000, 244900),
	('pixazo', 'seedream-5.5', 'picture', 'USD', 20000000000, 0),
	('pixazo', 'seedream-5.5', 'reference-picture', 'USD', 8000000000, 0),
	('zenmux', 'gpt-6-luna', 'cached-input-token', 'USD', 10000, 0),
	('zenmux', 'gpt-6-luna', 'input-token', 'USD', 100000, 0),
	('zenmux', 'gpt-6-luna', 'output-token', 'USD', 500000, 0),
	('zenmux', 'gpt-6.1-terra', 'cached-input-token', 'USD', 50000, 0),
	('zenmux', 'gpt-6.1-terra', 'input-token', 'USD', 1000000, 0),
	('zenmux', 'gpt-6.1-terra', 'output-token', 'USD', 5000000, 0),
	('zenmux', 'gpt-6.2-sol', 'cached-input-token', 'USD', 100000, 0),
	('zenmux', 'gpt-6.2-sol', 'input-token', 'USD', 2000000, 0),
	('zenmux', 'gpt-6.2-sol', 'output-token', 'USD', 10000000, 0),
	('zenmux', 'gpt-image-2.5-sunburst', 'image-input-token', 'USD', 8000000, 0),
	('zenmux', 'gpt-image-2.5-sunburst', 'image-output-token', 'USD', 30000000, 0),
	('zenmux', 'gpt-image-2.5-sunburst', 'input-token', 'USD', 5000000, 0),
	('zenmux', 'muse-image-1.0', 'picture', 'USD', 10000000000, 0),
	('zenmux', 'seedream-5.5', 'picture', 'USD', 20000000000, 0),
	('zenmux', 'seedream-5.5', 'reference-picture', 'USD', 0, 0);
