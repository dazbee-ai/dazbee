// The routes of a workspace, its brands and their designs: the workspace's summary and name, a brand's website, renaming,
// copying and deleting a design, its picture and size for the library, and the token that opens it on
// the sync server. Each is mounted under the workspace it is for.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'

import { grantsOf } from '@dazbee/ai'
import { aiJobs, aiLedger, brands, type Db } from '@dazbee/db'
import {
  type BrandWebsite,
  CreateBrand,
  CreateDesign,
  type DesignCover,
  type DesignThumbnail,
  DuplicateDesign,
  type OpenedDesign,
  type RecentItem,
  SetBrandWebsite,
  type SyncToken,
  SyncTokenRequest,
  UpdateDesign,
  UpdateWorkspace,
  USAGE_ACTIONS,
  type UsageAction,
  type WorkspaceUsage,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'
import { signSyncToken } from '@dazbee/sync-token'

import { listBoards } from '../boards/boards.ts'
import { type BrandScans, scanNewBrand, websiteLink } from '../brand-kits/brand-scan.ts'
import { designCover, ensureDesignThumbnail } from '../drawing/design-thumbnails.ts'
import { body, type Env, error, requireManager, requireUnlimited, requireWriter } from '../http.ts'
import { userName } from '../sign-in/session.ts'
import { signedLink } from '../storage-keys.ts'
import {
  createDesign,
  deleteDesign,
  designSchemaVersion,
  findDesign,
  listDesigns,
  storedDesign,
  updateDesign,
} from './designs.ts'
import { createBrand, findWorkspace, listBrands, markWorkspaceUsed, updateWorkspace } from './workspace.ts'

/** The workspace itself, at the path it is mounted at. */
export function workspaceRoutes({ db }: { db: Db }): Hono<Env> {
  const app = new Hono<Env>()

  // Every page reads it, so it notes the visit: sign-in opens the workspace used last.
  app.get('/', async (c) => {
    const { workspaceId } = c.var.membership
    const [workspace] = await Promise.all([
      findWorkspace(db, workspaceId),
      markWorkspaceUsed(db, workspaceId, c.var.session.userId),
    ])
    return workspace ? c.json(workspace) : c.json(error('No such workspace'), 404)
  })

  // Settings renames the workspace.
  app.patch('/', requireManager, async (c) => {
    const input = await body(c.req.raw, UpdateWorkspace)
    if (input instanceof Response) return input
    const workspace = await updateWorkspace(db, c.var.membership.workspaceId, input)
    return workspace ? c.json(workspace) : c.json(error('No such workspace'), 404)
  })

  // Member-facing AI allowance summary for the sidebar usage meter and Settings → Usage (percent only).
  app.get('/usage', async (c) => {
    const grants = await grantsOf(db, c.var.membership.workspaceId)
    const live = grants.filter((g) => g.live)
    const given = live.reduce((sum, g) => sum + g.amount, 0n)
    const emptyActions = USAGE_ACTIONS.map((action) => ({ action, percentUsed: 0 }))
    if (live.length === 0 || given <= 0n) {
      return c.json({ percentUsed: 0, resetsAt: null, byAction: emptyActions } satisfies WorkspaceUsage)
    }
    const remaining = live.reduce((sum, g) => sum + g.left, 0n)
    const share = Math.min(1, Math.max(0, 1 - Number(remaining > 0n ? remaining : 0n) / Number(given)))
    const liveIds = live.map((g) => g.id)
    const rows = await db
      .select({
        kind: aiJobs.kind,
        net: sql<string>`coalesce(sum(${aiLedger.amount}), 0)`,
      })
      .from(aiLedger)
      .innerJoin(aiJobs, eq(aiJobs.id, aiLedger.jobId))
      .where(inArray(aiLedger.grantId, liveIds))
      .groupBy(aiJobs.kind)
    const spentByAction: Record<UsageAction, bigint> = {
      rounds: 0n,
      refine: 0n,
      resize: 0n,
      layering: 0n,
    }
    for (const row of rows) {
      const spent = -BigInt(row.net)
      if (spent <= 0n) continue
      const bucket = usageActionOf(row.kind)
      if (bucket) spentByAction[bucket] += spent
    }
    const byAction = USAGE_ACTIONS.map((action) => ({
      action,
      percentUsed: Math.min(100, Math.max(0, Math.round((Number(spentByAction[action]) / Number(given)) * 100))),
    }))
    return c.json({
      percentUsed: Math.round(share * 100),
      resetsAt: live[0]?.expiresAt.toISOString() ?? null,
      byAction,
    } satisfies WorkspaceUsage)
  })

  return app
}

function usageActionOf(kind: string): UsageAction | null {
  if (kind === 'round' || kind === 'more-like-this' || kind === 'try-again') return 'rounds'
  if (kind === 'refine' || kind === 'resize' || kind === 'layering') return kind
  return null
}

/** The workspace's brands and their designs, below the path the workspace is mounted at. */
export function brandRoutes({
  db,
  storage,
  syncSecret,
  scans,
}: {
  db: Db
  storage: Storage
  syncSecret: string
  /** Where scans' AI jobs are sent, and whether scanning is on: a brand made with a website is scanned. */
  scans: Omit<BrandScans, 'db'>
}): Hono<Env> {
  const app = new Hono<Env>()

  app.get('/brands', async (c) => {
    const { workspaceId, brandIds } = c.var.membership
    return c.json(await listBrands(db, workspaceId, brandIds))
  })

  app.post('/brands', requireWriter, requireUnlimited, async (c) => {
    const input = await body(c.req.raw, CreateBrand)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const brand = await createBrand(db, workspaceId, input.name, input.website)
    if (input.website) await scanNewBrand(db, scans, { workspace: workspaceId, brand, member: c.var.session.userId })
    return c.json(brand, 201)
  })

  // The brand's website, saved as an https link when it names no scheme, for the kit page's scan to read.
  app.put('/brands/:brandId/website', requireWriter, async (c) => {
    const input = await body(c.req.raw, SetBrandWebsite)
    if (input instanceof Response) return input
    const website = websiteLink(input.website)
    if (!website) return c.json(error('Give the brand’s website, such as example.com'), 400)
    const { workspaceId } = c.var.membership
    await db
      .update(brands)
      .set({ website })
      .where(and(eq(brands.id, c.var.brand.id), eq(brands.workspaceId, workspaceId)))
    return c.json({ website } satisfies BrandWebsite)
  })

  app.get('/brands/:brandId/designs', async (c) => {
    const { workspaceId } = c.var.membership
    const drafts = c.req.query('drafts')
    const projectId = c.req.query('projectId')
    const filter = drafts === 'true' ? { projectId: null } : projectId ? { projectId } : {}
    return c.json(await listDesigns(db, workspaceId, c.var.brand.id, filter))
  })

  // Unified Home recents feed: Designs and Boards sorted newest-updated first, with optional kind/project filters.
  app.get('/brands/:brandId/recents', async (c) => {
    const { workspaceId } = c.var.membership
    const brandId = c.var.brand.id
    const kind = c.req.query('kind') ?? 'all'
    const drafts = c.req.query('drafts')
    const projectId = c.req.query('projectId')
    const filter = drafts === 'true' ? { projectId: null } : projectId ? { projectId } : {}
    const [designList, boardList] = await Promise.all([
      kind === 'boards' ? Promise.resolve([]) : listDesigns(db, workspaceId, brandId, filter),
      kind === 'designs' ? Promise.resolve([]) : listBoards(db, workspaceId, brandId, filter),
    ])
    const items: RecentItem[] = [
      ...designList.map((item) => ({ kind: 'design' as const, item })),
      ...boardList.map((item) => ({ kind: 'board' as const, item })),
    ].sort((a, b) => (a.item.updatedAt < b.item.updatedAt ? 1 : a.item.updatedAt > b.item.updatedAt ? -1 : 0))
    return c.json(items)
  })

  app.post('/brands/:brandId/designs', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, CreateDesign)
    if (input instanceof Response) return input
    return c.json(
      await createDesign(db, workspaceId, c.var.brand.id, input.name, input.content, {
        projectId: input.projectId,
        sourceBoardId: input.sourceBoardId,
        sourceTakeId: input.sourceTakeId,
      }),
      201,
    )
  })

  // The design as the editor opens it, with the member asking: the editor takes up only their tab
  // copies on the device (D9).
  app.get('/brands/:brandId/designs/:designId', async (c) => {
    const { workspaceId } = c.var.membership
    const { userId } = c.var.session
    const design = await findDesign(db, workspaceId, c.var.brand.id, c.req.param('designId'))
    return design
      ? c.json({ ...design, member: { userId, workspaceId } } satisfies OpenedDesign)
      : c.json(error('No such design'), 404)
  })

  // A design's name or project assignment; its content is the sync server's.
  app.patch('/brands/:brandId/designs/:designId', requireWriter, async (c) => {
    const input = await body(c.req.raw, UpdateDesign)
    if (input instanceof Response) return input
    const design = await updateDesign(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('designId'), input)
    return design ? c.json(design) : c.json(error('No such design'), 404)
  })

  // A copy of the design as it is stored now, in the same brand.
  app.post('/brands/:brandId/designs/:designId/duplicate', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const original = await findDesign(db, workspaceId, c.var.brand.id, c.req.param('designId'))
    if (!original) return c.json(error('No such design'), 404)
    const input = await body(c.req.raw, DuplicateDesign)
    if (input instanceof Response) return input
    const content = await storedDesign(db, original.id)
    if (!content) return c.json(error('This design has nothing stored to copy yet'), 409)
    return c.json(
      await createDesign(
        db,
        workspaceId,
        original.brandId,
        input.name ?? `${original.name} copy`.slice(0, 120),
        content,
        { projectId: original.projectId },
      ),
      201,
    )
  })

  app.delete('/brands/:brandId/designs/:designId', requireWriter, async (c) => {
    const deleted = await deleteDesign(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('designId'))
    return deleted ? c.body(null, 204) : c.json(error('No such design'), 404)
  })

  // The cover frame's size alone, read without drawing, for the home to lay out its bento (#84).
  app.get('/brands/:brandId/designs/:designId/cover', async (c) => {
    const design = await findDesign(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('designId'))
    if (!design) return c.json(error('No such design'), 404)
    const cover = await designCover(db, c.var.membership.workspaceId, design)
    return cover ? c.json(cover satisfies DesignCover) : c.json(error('This design has nothing to show yet'), 404)
  })

  app.get('/brands/:brandId/designs/:designId/thumbnail', async (c) => {
    const { workspaceId } = c.var.membership
    const design = await findDesign(db, workspaceId, c.var.brand.id, c.req.param('designId'))
    if (!design) return c.json(error('No such design'), 404)
    const cover = await ensureDesignThumbnail(db, storage, workspaceId, design)
    if (!cover) return c.json(error('This design has nothing to show yet'), 404)
    const { url, expiresAt } = await signedLink(storage, cover.key)
    return c.json({ url, width: cover.width, height: cover.height, expiresAt } satisfies DesignThumbnail)
  })

  // A token for the sync server, only after the same workspace and brand checks as opening the design,
  // carrying the member's role, which decides whether their connection may write, the design's
  // schema version, below which a tab may not open it, and their name, which the other tabs show. An
  // agent's token carries the role its access caps, and the agent's name its tab is shown by: the one
  // asked for, without control or format characters (such as a change of writing direction), else
  // "AI agent". A person's session names no agent.
  app.post('/brands/:brandId/designs/:designId/sync-token', async (c) => {
    const { workspaceId, role } = c.var.membership
    const { userId, agent } = c.var.session
    const input = await body(c.req.raw, SyncTokenRequest, { optional: true })
    if (input instanceof Response) return input
    if (!agent && input.agent !== undefined) return c.json(error('Only an agent’s token names an agent'), 400)
    const designId = c.req.param('designId')
    const schemaVersion = await designSchemaVersion(db, workspaceId, c.var.brand.id, designId)
    if (schemaVersion === null) return c.json(error('No such design'), 404)
    const name = await userName(db, userId)
    const agentName = agent ? { agent: input.agent?.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() || 'AI agent' } : {}
    const payload = { designId, workspaceId, userId, role, schemaVersion, name, ...agentName }
    const { token, expiresAt } = signSyncToken(syncSecret, payload)
    return c.json({
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      member: { userId, workspaceId },
    } satisfies SyncToken)
  })

  return app
}
