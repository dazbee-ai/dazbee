// Curated rows, paginated category browsing, and search over @dazbee/graphics for the editor's Graphics tab.
// Local SVG sets (Tabler, Phosphor, Fluent Emoji flat, Open Doodles, Open Peeps, Humaaans) are always
// available on disk; storage-bundled packs (Coolshapes, 3dicons, dddoodle, Fluent Emoji 3D, unDraw, ManyPixels)
// are included whenever PUBLIC_BUNDLED_URL is set or workspace storage holds them.
import { artworkOf } from '@dazbee/graphics'

import { GRAPHIC_CATEGORIES, type GraphicCategory } from '@/lib/graphics-catalog.ts'
import { ApiFailure, bundledLink, hasBrandAccess } from '@/lib/server/api.ts'
import { publicBundledBaseUrl, queryGraphicsCatalog } from '@/lib/server/graphics.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

async function hasBundledStorage(workspaceId: string, publicUrl: string | null): Promise<boolean> {
  if (publicUrl) return true
  const probe = artworkOf('coolshapes', 'ellipse-1')?.files.solid?.sha256
  if (!probe) return false
  try {
    return (await bundledLink(workspaceId, probe, { signIn: false })) !== null
  } catch (error) {
    if (error instanceof ApiFailure && (error.status === 401 || error.status === 403)) throw error
    return false
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  try {
    if (!(await hasBrandAccess(workspaceId, brandId))) {
      return Response.json({ error: 'No such brand' }, { status: 404 })
    }
    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
    const rawKind = (url.searchParams.get('kind') ?? 'all') as GraphicCategory
    const kind: GraphicCategory = GRAPHIC_CATEGORIES.includes(rawKind) ? rawKind : 'all'
    const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0)
    const limit = Math.min(96, Math.max(4, Number.parseInt(url.searchParams.get('limit') ?? '48', 10) || 48))
    const publicBundledUrl = publicBundledBaseUrl()
    const bundledAvailable = await hasBundledStorage(workspaceId, publicBundledUrl)

    const answer = queryGraphicsCatalog({ q, kind, offset, limit, bundledAvailable, publicBundledUrl })
    return Response.json(answer, { headers: { 'cache-control': 'private, max-age=120' } })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
