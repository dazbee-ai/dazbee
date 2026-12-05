// Member-facing workspace AI allowance usage percentage at /w/[workspace]/usage.
import { getWorkspaceUsage } from '@/lib/server/api.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params
  try {
    return Response.json(await getWorkspaceUsage(workspaceId), { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
