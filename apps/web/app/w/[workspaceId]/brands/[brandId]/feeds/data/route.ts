// Brand feeds collection route at /w/[workspaceId]/brands/[brandId]/feeds/data.
import { CreateFeed } from '@dazbee/schema'

import { createFeed, feedRouteFailure, listFeeds } from '@/lib/server/feeds-api.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  try {
    const feeds = await listFeeds(workspaceId, brandId)
    return Response.json({ feeds }, { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return feedRouteFailure(e)
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const parsed = CreateFeed.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  try {
    return Response.json(await createFeed(workspaceId, brandId, parsed.data), { status: 201 })
  } catch (e) {
    return feedRouteFailure(e)
  }
}
