// One of the brand's looks, at /w/[workspace]/brands/[brand]/kit/looks/[lookId]: switched off, so new drafts don't use
// it, or back on.
import { SetLookOff } from '@dazbee/schema'

import { setLookOff } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; lookId: string }> },
) {
  const { workspaceId, brandId, lookId } = await params
  const input = SetLookOff.safeParse(await request.json().catch(() => null))
  if (!input.success) return Response.json({ error: 'Say whether the look is off' }, { status: 400 })
  try {
    await setLookOff(workspaceId, brandId, lookId, input.data.off)
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
