// Brand library tables: asset folders, assets, brand kits, past ads, templates, and font faces.
// Split from tables.ts to keep each file concise.
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

import type {
  AdRead,
  BrandAccounts,
  BrandLooks,
  BrandProfile,
  BrandTextStyle,
  FullRead,
  PastAdScreen,
  PastAdSource,
} from '@dazbee/schema'

import { boards, brands, designs, projects, workspaces } from './tables.ts'

/** The types of image an upload link takes. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const
/** Every asset MIME type stored in `assets` (images, videos, and audio). */
export const ASSET_TYPES = [
  ...IMAGE_TYPES,
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/mp4',
  'audio/ogg',
] as const
/** High-level media kind stored on `assets`. */
export const MEDIA_KINDS = ['image', 'video', 'audio'] as const

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/**
 * User-created nested folders inside a brand's asset library (or inside a project's auto-folder).
 * Deleting a folder sets `folder_id = null` on assets as a DB safety net; the API transactionally
 * reparents child folders and moves direct assets up to the deleted folder's parent.
 */
export const assetFolders = pgTable(
  'asset_folders',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    brandId: text('brand_id').notNull(),
    /** Optional project auto-folder owner; null for folders under Brand root. */
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    /** Nullable parent folder for nesting (max depth enforced by API). */
    parentId: text('parent_id').references((): AnyPgColumn => assetFolders.id, { onDelete: 'set null' }),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('asset_folders_brand_parent').on(t.workspaceId, t.brandId, t.parentId),
    index('asset_folders_brand_project').on(t.workspaceId, t.brandId, t.projectId),
    uniqueIndex('asset_folders_sibling_name').on(
      t.brandId,
      sql`coalesce(${t.projectId}, '')`,
      sql`coalesce(${t.parentId}, '')`,
      sql`lower(${t.name})`,
    ),
    foreignKey({
      name: 'asset_folders_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
  ],
)

/**
 * A media asset (image, SVG, video, or audio) a brand uploaded. The original is stored once per
 * workspace under its SHA-256 (workspaces/<workspace>/originals/<sha256>), with a small copy for
 * the asset library next to it (workspaces/<workspace>/thumbnails/<sha256>); each brand that
 * uploads it gets one asset row, with its own name and tags (#52).
 */
export const assets = pgTable(
  'assets',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    brandId: text('brand_id').notNull(),
    /** Project scope: shared across the project's page, board, and all designs. Null for brand or loose draft assets. */
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    /** Loose draft design scope: keeps unattached draft uploads out of the brand library until promoted or moved to a project. */
    designId: text('design_id').references(() => designs.id, { onDelete: 'set null' }),
    /** Loose draft board scope: keeps unattached draft board uploads out of the brand library until promoted or moved to a project. */
    boardId: text('board_id').references(() => boards.id, { onDelete: 'set null' }),
    /** Optional user-created folder inside Brand root or inside the asset's Project auto-folder. */
    folderId: text('folder_id').references(() => assetFolders.id, { onDelete: 'set null' }),
    sha256: text().notNull(),
    contentType: text('content_type', { enum: ASSET_TYPES }).notNull(),
    mediaKind: text('media_kind', { enum: MEDIA_KINDS }).notNull().default('image'),
    durationMs: integer('duration_ms'),
    posterAssetId: text('poster_asset_id'),
    byteSize: integer('byte_size').notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    /** What the brand calls it; the file's name when it was uploaded. */
    name: text().notNull().default(''),
    /** Lowercase words the brand searches by, each once. */
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    /**
     * When the brand deleted it from its library. A deleted asset is no longer listed, but a design
     * that still names it (brought back by undo, or from a tab not yet saved) still draws it, and
     * uploading the same bytes again brings it back.
     */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('assets_brand_scope_sha256')
      .on(t.brandId, t.sha256)
      .where(sql`${t.projectId} is null and ${t.designId} is null and ${t.boardId} is null`),
    uniqueIndex('assets_project_scope_sha256')
      .on(t.brandId, t.projectId, t.sha256)
      .where(sql`${t.projectId} is not null`),
    uniqueIndex('assets_design_scope_sha256')
      .on(t.brandId, t.designId, t.sha256)
      .where(sql`${t.designId} is not null`),
    uniqueIndex('assets_board_scope_sha256')
      .on(t.brandId, t.boardId, t.sha256)
      .where(sql`${t.boardId} is not null`),
    index('assets_project').on(t.workspaceId, t.brandId, t.projectId),
    index('assets_design').on(t.workspaceId, t.brandId, t.designId),
    index('assets_board').on(t.workspaceId, t.brandId, t.boardId),
    index('assets_folder').on(t.workspaceId, t.brandId, t.folderId),
    index('assets_project_fk')
      .on(t.projectId)
      .where(sql`${t.projectId} is not null`),
    index('assets_design_fk')
      .on(t.designId)
      .where(sql`${t.designId} is not null`),
    index('assets_board_fk')
      .on(t.boardId)
      .where(sql`${t.boardId} is not null`),
    index('assets_folder_fk')
      .on(t.folderId)
      .where(sql`${t.folderId} is not null`),
    check('assets_single_scope', sql`num_nonnulls(${t.projectId}, ${t.designId}, ${t.boardId}) <= 1`),
    foreignKey({
      name: 'assets_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
  ],
)

/**
 * A brand's kit (#53): the colours, fonts and text styles designs bind to as `brand:<token>`, its
 * logo and its tone of voice. One row per brand, made the first time the kit is saved.
 */
export const brandKits = pgTable(
  'brand_kits',
  {
    brandId: text('brand_id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    colors: jsonb().$type<{ token: string; name: string; value: string }[]>().notNull().default([]),
    fonts: jsonb().$type<{ token: string; name: string; family: string }[]>().notNull().default([]),
    logoAssetId: text('logo_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    voice: text().notNull().default(''),
    textStyles: jsonb('text_styles').$type<BrandTextStyle[]>().notNull().default([]),
    // The brand profile its latest brand scan wrote, with the person's edits; null before the first scan.
    profile: jsonb().$type<BrandProfile>(),
    // The site's fonts the latest scan found and Dazbee's font catalog doesn't have, for the person to upload.
    unmatchedFonts: text('unmatched_fonts').array().notNull().default([]),
    // The brand's accounts its latest scan found from its website, and the person's corrections; null before both.
    accounts: jsonb().$type<BrandAccounts>(),
    // Whether the person deleted the Products feed a scan made, so that no scan makes it again.
    productsFeedDeleted: boolean('products_feed_deleted').notNull().default(false),
    // The brand's looks and brand core its latest scan or rebuild built, with the looks the person switched off; null
    // before the first.
    looks: jsonb().$type<BrandLooks>(),
    // The items a scan's screen set aside as not the brand's own design, as `<source>:<source id>`, so that no later
    // scan collects them again.
    setAside: text('set_aside').array().notNull().default([]),
    // When the kit was last saved; a row a scan made before any save holds the epoch. Writing the profile, the
    // unmatched fonts, the accounts or the Products feed's deletion never changes it.
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'brand_kits_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
  ],
)

/**
 * One of a brand's own ads or posts a brand scan kept: its picture, an asset of the brand tagged past-ad, where it came
 * from and its id there (the ad library's ad id or the post's code), its link, when it started running, its ad read
 * once read, and when the person removed it. A removed past ad is never added again nor read into a profile.
 */
export const pastAds = pgTable(
  'past_ads',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    brandId: text('brand_id').notNull(),
    assetId: text('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    /** The stored original of its picture, as the ad read is sent it; null for one kept before it was stored. */
    pictureKey: text('picture_key'),
    source: text({ enum: ['meta', 'instagram', 'linkedin'] })
      .$type<PastAdSource>()
      .notNull(),
    sourceId: text('source_id').notNull(),
    link: text(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    read: jsonb().$type<AdRead>(),
    /** The screen's answer for it: whether it is the brand's own design, what kind, what for. */
    screen: jsonb().$type<PastAdScreen>(),
    /** The scan job whose screen it is: a retried scan screens it again in the same call. */
    screenJob: text('screen_job'),
    /** Its full read: texts, colours, layout, devices, product, imagery; null until read. */
    fullRead: jsonb('full_read').$type<FullRead>(),
    /** For a repeat, the past ad that leads its design; null for a lead or a one-off. */
    leadId: text('lead_id').references((): AnyPgColumn => pastAds.id, { onDelete: 'set null' }),
    /** The look its design was put in, by the look's id; null when in none. Its look also lists it. */
    lookId: text('look_id'),
    /** How well its design fits its look, from 1 (barely) to 3 (clearly), as the grouping answers it; null when in none. */
    fit: smallint(),
    /** How many days a paid ad had run when it was collected; null for a post. */
    daysRunning: integer('days_running'),
    /** What the ad was where it ran, such as image, carousel or meme; null when not known. */
    adType: text('ad_type'),
    /** Its caption or ad text, and the notes collected with it (title, button, paid partnership). */
    caption: text(),
    notes: text(),
    /** The scan job, and its read call, that an unread past ad was given to: a retried scan reads it in the same call. */
    readJob: text('read_job'),
    readCall: integer('read_call'),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('past_ads_source').on(t.brandId, t.source, t.sourceId),
    index('past_ads_asset').on(t.assetId),
    foreignKey({
      name: 'past_ads_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
  ],
)

/**
 * A design saved to start others from (#54): its own copy of the document, as it was saved, and a
 * thumbnail in storage (workspaces/<workspace>/templates/<id>.png). A workspace template (no brand)
 * is for every brand of the workspace; a brand template for that brand only. Its images are assets
 * of the brand it was saved from; a design started in another brand gets its own assets of them.
 */
export const templates = pgTable(
  'templates',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    /** Null for a workspace template. */
    brandId: text('brand_id'),
    /** The brand whose design it was saved from, which owns the assets its images name. */
    fromBrandId: text('from_brand_id').notNull(),
    name: text().notNull(),
    content: jsonb().notNull(),
    /** The size of its cover frame, so a tile takes its shape before its thumbnail loads. */
    width: integer().notNull(),
    height: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('templates_workspace').on(t.workspaceId),
    foreignKey({
      name: 'templates_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
    foreignKey({
      name: 'templates_from_brand_in_workspace',
      columns: [t.fromBrandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
  ],
)

/**
 * One font file (#50): a family in one weight and style, or a variable font's range of weights in
 * one style (its weight is the range's default). Google Fonts faces are shared by every workspace
 * and have no workspace or brand (stored at fonts/google/<sha256>); a brand's uploads are its own
 * (workspaces/<workspace>/fonts/<sha256>). A family name is unique per brand, weight and style, so
 * uploading a face again replaces it.
 */
export const fontFaces = pgTable(
  'font_faces',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    brandId: text('brand_id'),
    source: text({ enum: ['google', 'upload'] }).notNull(),
    family: text().notNull(),
    weight: integer().notNull(),
    /** A variable font's lightest and heaviest weight; both null for a font of one weight. */
    weightMin: integer('weight_min'),
    weightMax: integer('weight_max'),
    style: text({ enum: ['normal', 'italic'] }).notNull(),
    /** Google's category, such as serif; null for uploads. */
    category: text(),
    sha256: text().notNull(),
    byteSize: integer('byte_size').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('font_faces_face').on(t.workspaceId, t.brandId, t.family, t.weight, t.style).nullsNotDistinct(),
    index('font_faces_brand').on(t.workspaceId, t.brandId),
    foreignKey({
      name: 'font_faces_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }),
    check(
      'font_faces_weights',
      sql`(${t.weightMin} is null and ${t.weightMax} is null) or (${t.weightMin} <= ${t.weight} and ${t.weight} <= ${t.weightMax} and ${t.weightMin} < ${t.weightMax})`,
    ),
    check(
      'font_faces_scope',
      sql`(${t.source} = 'google' and ${t.workspaceId} is null and ${t.brandId} is null) or (${t.source} = 'upload' and ${t.workspaceId} is not null and ${t.brandId} is not null)`,
    ),
  ],
)
