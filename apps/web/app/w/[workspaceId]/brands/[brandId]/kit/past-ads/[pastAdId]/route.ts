// One past ad, at /w/[workspace]/brands/[brand]/kit/past-ads/[pastAdId]: removed from the looks' next rebuild and
// every later plan, or put back.
import { SetPastAdRemoved } from '@dazbee/schema'

import { setPastAdRemoved } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; pastAdId: string }> },
) {
  const { workspaceId, brandId, pastAdId } = await params
  const input = SetPastAdRemoved.safeParse(await request.json().catch(() => null))
  if (!input.success) return Response.json({ error: 'Say whether the past ad is removed' }, { status: 400 })
  try {
    await setPastAdRemoved(workspaceId, brandId, pastAdId, input.data.removed)
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
