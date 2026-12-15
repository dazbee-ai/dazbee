// The kit rebuild, at /w/[workspace]/brands/[brand]/kit/rebuild: the brand style read again from the past ads left in.
import { startKitRebuild } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  try {
    return Response.json(await startKitRebuild(workspaceId, brandId), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
