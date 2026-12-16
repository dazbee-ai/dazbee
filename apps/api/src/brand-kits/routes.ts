// The routes of a brand's kit: reading it and saving it whole; reading what the brand's scans learned and editing its
// brand profile; reading its looks, switching one off and rebuilding them; and scanning the brand's website and
// reading how the scan goes, with the pictures it shows as it plays.
import { Hono } from 'hono'
import type { PgBoss } from 'pg-boss'

import { getBrandKit, saveBrandKit } from '@dazbee/ai'
import type { Db } from '@dazbee/db'
import {
  type AccountCorrected,
  BrandAccountKind,
  type BrandScanRefusal,
  type BrandScanRefused,
  CorrectAccount,
  EditProfileField,
  ProfileFieldName,
  SaveBrandKit,
  SetLookOff,
  SetPastAdRemoved,
  StartBrandScan,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { body, type Env, error, requireWriter } from '../http.ts'
import {
  brandProfileView,
  correctAccount,
  editProfile,
  type ProfileEditRefusal,
  setPastAdRemoved,
} from './brand-profile.ts'
import { scanPicture, scanStatus, startBrandScan, startKitRebuild, websiteLink } from './brand-scan.ts'
import { kitLooksView, setLookOff } from './kit-looks.ts'

/** What each refusal to start a scan answers. */
const SCAN_REFUSED: Record<BrandScanRefusal, [string, 400 | 403 | 409 | 429 | 503]> = {
  off: ['Website scans are off here', 503],
  'no-website': ['Give the brand’s website, such as example.com', 400],
  'brand-limit': ['This brand was scanned today; scan it again tomorrow', 429],
  'workspace-limit': ['This workspace scanned as many brands as it may today; scan again tomorrow', 429],
  busy: ['This brand’s kit is being scanned or rebuilt; try again when that ends', 409],
  'not-allowed': ['Only an Owner, Admin or Editor can use AI', 403],
  'used-up': ['This month’s AI is used up', 409],
  stopped: ['AI is paused for today. Try again tomorrow', 503],
}

/**
 * What a refusal to start a kit rebuild answers when the brand has nothing to rebuild from or the day's rebuilds are
 * used; any other refusal answers as a scan's does.
 */
const REBUILD_REFUSED: Record<
  'no-looks' | 'no-past-ads' | 'brand-limit' | 'workspace-limit',
  [string, 404 | 409 | 429]
> = {
  'no-looks': ['This brand has no looks yet; scan its website first', 404],
  'no-past-ads': ['Keep at least two past ads to rebuild the looks from', 409],
  'brand-limit': ['This brand’s looks were rebuilt today; rebuild them again tomorrow', 429],
  'workspace-limit': ['This workspace rebuilt as many brands’ looks as it may today; rebuild again tomorrow', 429],
}

/** What each refusal of a profile edit answers. */
const EDIT_REFUSED: Record<ProfileEditRefusal, [string, 400 | 404]> = {
  'no-profile': ['This brand has no profile yet; scan its website first', 404],
  invalid: ['That is not a value this field takes', 400],
}

export function brandKitRoutes({
  db,
  storage,
  scans,
}: {
  db: Db
  storage: Storage
  /** Where scans' AI jobs are sent, and whether scanning is on. */
  scans: { boss: PgBoss | null; queue: string; on: boolean }
}): Hono<Env> {
  const app = new Hono<Env>()

  // Brand kits (#53): the colours, fonts and text styles designs bind to, the logo and the tone of voice.
  app.get('/brands/:brandId/kit', async (c) => {
    const { workspaceId } = c.var.membership
    return c.json(await getBrandKit(db, workspaceId, c.var.brand.id))
  })

  app.put('/brands/:brandId/kit', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, SaveBrandKit)
    if (input instanceof Response) return input
    const saved = await saveBrandKit(db, workspaceId, c.var.brand.id, input)
    if (saved === 'changed') return c.json(error('This kit changed since you opened it'), 409)
    return c.json(saved)
  })

  // What the brand's scans learned: its website, its brand profile and the site's fonts Dazbee doesn't have.
  app.get('/brands/:brandId/kit/profile', async (c) => {
    return c.json(await brandProfileView(db, c.var.membership.workspaceId, c.var.brand.id))
  })

  // The person's edit of one profile field, kept above what any later scan finds.
  app.put('/brands/:brandId/kit/profile/:field', requireWriter, async (c) => {
    const field = ProfileFieldName.safeParse(c.req.param('field'))
    if (!field.success) return c.json(error('No such profile field'), 404)
    const input = await body(c.req.raw, EditProfileField)
    if (input instanceof Response) return input
    if (input.value === undefined) return c.json(error('Give the field’s value'), 400)
    const edited = await editProfile(db, c.var.membership.workspaceId, c.var.brand.id, field.data, input.value)
    if (typeof edited === 'string') return c.json(error(EDIT_REFUSED[edited][0]), EDIT_REFUSED[edited][1])
    return c.json(edited)
  })

  // A profile field back to what the latest scan found, its edit dropped.
  app.delete('/brands/:brandId/kit/profile/:field', requireWriter, async (c) => {
    const field = ProfileFieldName.safeParse(c.req.param('field'))
    if (!field.success) return c.json(error('No such profile field'), 404)
    const reset = await editProfile(db, c.var.membership.workspaceId, c.var.brand.id, field.data, undefined)
    if (typeof reset === 'string') return c.json(error(EDIT_REFUSED[reset][0]), EDIT_REFUSED[reset][1])
    return c.json(reset)
  })

  // The brand's looks and every design its scans kept, as the kit page shows them.
  app.get('/brands/:brandId/kit/looks', async (c) => {
    return c.json(await kitLooksView(db, c.var.membership.workspaceId, c.var.brand.id))
  })

  // A look switched off, so no plan uses it, or back on; at once, without a rebuild.
  app.put('/brands/:brandId/kit/looks/:lookId', requireWriter, async (c) => {
    const input = await body(c.req.raw, SetLookOff)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const done = await setLookOff(db, workspaceId, c.var.brand.id, c.req.param('lookId'), input.off)
    return done ? c.body(null, 204) : c.json(error('No such look'), 404)
  })

  // A past ad, with the other versions of a design it leads, removed from every later plan, or put back; the looks
  // are then out of date until a rebuild.
  app.patch('/brands/:brandId/kit/past-ads/:pastAdId', requireWriter, async (c) => {
    const input = await body(c.req.raw, SetPastAdRemoved)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const done = await setPastAdRemoved(db, workspaceId, c.var.brand.id, c.req.param('pastAdId'), input.removed)
    return done ? c.body(null, 204) : c.json(error('No such past ad'), 404)
  })

  // The person's correction of an account, kept above what scans find, then a Refresh started under the day's limits.
  app.put('/brands/:brandId/kit/accounts/:kind', requireWriter, async (c) => {
    const kind = BrandAccountKind.safeParse(c.req.param('kind'))
    if (!kind.success) return c.json(error('No such account'), 404)
    const input = await body(c.req.raw, CorrectAccount)
    if (input instanceof Response) return input
    const link = input.link === null ? null : websiteLink(input.link)
    if (link === null && input.link !== null) return c.json(error('Give the account’s link'), 400)
    const workspace = c.var.membership.workspaceId
    const accounts = await correctAccount(db, workspace, c.var.brand.id, kind.data, link ? { link } : null)
    const starter = { workspace, brand: c.var.brand, member: c.var.session.userId }
    const started = await startBrandScan({ db, ...scans }, starter)
    const answer: AccountCorrected = started.ok
      ? { accounts, scan: started.status, refused: null }
      : {
          accounts,
          scan: null,
          refused: { error: SCAN_REFUSED[started.refusal][0], refusal: started.refusal, nextAt: started.nextAt },
        }
    return c.json(answer)
  })

  // The brand's latest scan, stage by stage, and when the next may start.
  app.get('/brands/:brandId/scan', async (c) => {
    const { workspaceId } = c.var.membership
    return c.json(await scanStatus(db, workspaceId, c.var.brand.id, scans.on && scans.boss !== null))
  })

  // A picture the brand's scan shows as it plays, by its place in the scan's progress, scaled down.
  app.get('/brands/:brandId/scan/:jobId/pictures/:place', async (c) => {
    const place = Number(c.req.param('place'))
    if (!Number.isInteger(place) || place < 0) return c.json(error('No such picture'), 404)
    const where = { workspace: c.var.membership.workspaceId, brand: c.var.brand.id, job: c.req.param('jobId') }
    const picture = await scanPicture(db, storage, { ...where, place })
    if (!picture) return c.json(error('No such picture'), 404)
    return c.body(picture.bytes.slice(), 200, {
      'content-type': picture.contentType,
      'cache-control': 'private, max-age=3600',
    })
  })

  // A scan of the brand's website, saving the website given first; 201 with its status, or why it wasn't started.
  app.post('/brands/:brandId/scan', requireWriter, async (c) => {
    const input = await body(c.req.raw, StartBrandScan, { optional: true })
    if (input instanceof Response) return input
    const starter = { workspace: c.var.membership.workspaceId, brand: c.var.brand, member: c.var.session.userId }
    const started = await startBrandScan({ db, ...scans }, starter, input.website)
    if (started.ok) return c.json(started.status, 201)
    const [message, status] = SCAN_REFUSED[started.refusal]
    return c.json(
      { ...error(message), refusal: started.refusal, nextAt: started.nextAt } satisfies BrandScanRefused,
      status,
    )
  })

  // A rebuild of the brand's looks from the past ads left in; 201 with its job, or why it wasn't started.
  app.post('/brands/:brandId/kit/rebuild', requireWriter, async (c) => {
    const starter = { workspace: c.var.membership.workspaceId, brand: c.var.brand, member: c.var.session.userId }
    const started = await startKitRebuild({ db, ...scans }, starter)
    if (started.ok) return c.json({ job: started.job }, 201)
    const { refusal } = started
    const [message, status] =
      refusal in REBUILD_REFUSED
        ? REBUILD_REFUSED[refusal as keyof typeof REBUILD_REFUSED]
        : SCAN_REFUSED[refusal as BrandScanRefusal]
    return c.json({ ...error(message), refusal, nextAt: started.nextAt }, status)
  })

  return app
}
