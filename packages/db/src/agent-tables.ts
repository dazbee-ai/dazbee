// Agent OAuth and upload-link tables (ADR-0019): registered clients, member accesses, hashed tokens
// and authorizations, and one-time upload links. Split from tables.ts to keep each file concise.
import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

import { IMAGE_TYPES } from './asset-tables.ts'
import { brands, users, workspaces } from './tables.ts'

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

/** The kinds of agent token: an access token, sent with each request, and the refresh token that renews it. */
const AGENT_TOKEN_KINDS = ['access', 'refresh'] as const

/** The kinds of agent authorization: a person's sign-in request waiting for their consent, and the code it gives. */
const AGENT_AUTHORIZATION_KINDS = ['request', 'code'] as const

/**
 * A program that registered to sign agents in through OAuth (ADR-0019), such as Claude Code: its name and
 * the addresses it may be sent back to. Registration is open, so a name is the client's own word.
 */
export const agentClients = pgTable('agent_clients', {
  id: text().primaryKey(),
  name: text().notNull(),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  createdAt: createdAt(),
})

/**
 * An agent access (ADR-0019): what a member let one agent do in one workspace: the brands it may open, a list
 * or null for every brand the member sees, and whether it writes. It never reaches more than the membership
 * does, read again on every request. It goes with the person or the workspace, and is marked ended when the
 * member ends it, leaves or is removed, so being invited back brings none back.
 */
export const agentAccesses = pgTable(
  'agent_accesses',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    brandIds: jsonb('brand_ids').$type<string[]>(),
    writes: boolean().notNull(),
    /** The client that signed the agent in; null once its registration is gone, when the name still names it. */
    clientId: text('client_id').references(() => agentClients.id, { onDelete: 'set null' }),
    clientName: text('client_name').notNull(),
    createdAt: createdAt(),
    /** When a token of it was last taken, written at most once a minute; null until its first use. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('agent_accesses_member').on(t.workspaceId, t.userId)],
)

/**
 * A token of an agent access, kept only as the SHA-256 of the token, so no row holds a token. A refresh token
 * is swapped once for a new pair; `swapped_at` says when.
 */
export const agentTokens = pgTable(
  'agent_tokens',
  {
    hash: text().primaryKey(),
    accessId: text('access_id')
      .notNull()
      .references(() => agentAccesses.id, { onDelete: 'cascade' }),
    kind: text({ enum: AGENT_TOKEN_KINDS }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    swappedAt: timestamp('swapped_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('agent_tokens_access').on(t.accessId),
    check('agent_tokens_kind', sql`${t.kind} in (${sql.raw(AGENT_TOKEN_KINDS.map((kind) => `'${kind}'`).join(', '))})`),
  ],
)

/**
 * An agent's sign-in (ADR-0019), kept only as the SHA-256 of its random id, so no row holds one. A request
 * holds what the client asked for (its redirect URI, state and PKCE challenge) while the person decides; their
 * consent swaps it for a code, which holds their choice too (who, the workspace, brands and writing) and is
 * swapped once for the access and its first tokens.
 */
export const agentAuthorizations = pgTable(
  'agent_authorizations',
  {
    hash: text().primaryKey(),
    kind: text({ enum: AGENT_AUTHORIZATION_KINDS }).notNull(),
    clientId: text('client_id')
      .notNull()
      .references(() => agentClients.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    /** The client's `state`, given back with the code; null when it gave none. */
    state: text(),
    /** The PKCE challenge, S256 of the client's verifier. */
    codeChallenge: text('code_challenge').notNull(),
    /** A code's person and workspace; null for a request. */
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    /** A code's brands, or null for every brand the member sees, as an access's. */
    brandIds: jsonb('brand_ids').$type<string[]>(),
    writes: boolean(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** The access a code was swapped for, which a second use of the code ends; null until then. */
    accessId: text('access_id').references(() => agentAccesses.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('agent_authorizations_expires').on(t.expiresAt),
    check(
      'agent_authorizations_kind',
      sql`${t.kind} in (${sql.raw(AGENT_AUTHORIZATION_KINDS.map((kind) => `'${kind}'`).join(', '))})`,
    ),
  ],
)

/**
 * A one-time link an agent sends one file to (`upload_image`), kept only as the SHA-256 of its random token, so no
 * row holds a link. It adds one file of `content_type` to one brand's asset library, named `name` and tagged
 * `tags`, for the member who asked for it, through their agent access when `access_id` is set. It works until
 * `expires_at`, and the first file sent to it spends it (`used_at`).
 */
export const uploadLinks = pgTable(
  'upload_links',
  {
    hash: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    brandId: text('brand_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessId: text('access_id').references(() => agentAccesses.id, { onDelete: 'cascade' }),
    contentType: text('content_type', { enum: IMAGE_TYPES }).notNull(),
    name: text().notNull(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('upload_links_expires').on(t.expiresAt),
    foreignKey({
      name: 'upload_links_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }).onDelete('cascade'),
  ],
)
