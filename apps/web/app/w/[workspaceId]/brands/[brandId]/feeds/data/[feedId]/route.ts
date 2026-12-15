// Single brand feed route at /w/[workspaceId]/brands/[brandId]/feeds/data/[feedId].
import { UpdateFeed } from '@dazbee/schema'

import { deleteFeed, feedRouteFailure, getFeed, updateFeed } from '@/lib/server/feeds-api.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; feedId: string }> },
) {
  const { workspaceId, brandId, feedId } = await params
  try {
    const feed = await getFeed(workspaceId, brandId, feedId)
    return Response.json(feed, { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return feedRouteFailure(e)
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; feedId: string }> },
) {
  const { workspaceId, brandId, feedId } = await params
  const parsed = UpdateFeed.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  try {
    return Response.json(await updateFeed(workspaceId, brandId, feedId, parsed.data))
  } catch (e) {
    return feedRouteFailure(e)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; feedId: string }> },
) {
  const { workspaceId, brandId, feedId } = await params
  try {
    await deleteFeed(workspaceId, brandId, feedId)
    return Response.json({ ok: true })
  } catch (e) {
    return feedRouteFailure(e)
  }
}
