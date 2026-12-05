// Unified Home recents feed (Designs + Boards) at /w/[workspace]/brands/[brand]/recents.
import { apiErrorResponse, listRecents } from '@/lib/server/projects.ts'

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const url = new URL(request.url)
  const rawKind = url.searchParams.get('kind')
  const kind = rawKind === 'designs' || rawKind === 'boards' ? rawKind : 'all'
  const drafts = url.searchParams.get('drafts') === 'true'
  const projectId = url.searchParams.get('projectId') ?? undefined
  try {
    return Response.json(
      await listRecents(workspaceId, brandId, {
        kind,
        ...(drafts ? { drafts: true } : projectId ? { projectId } : {}),
      }),
      { headers: { 'cache-control': 'private, no-store' } },
    )
  } catch (e) {
    return apiErrorResponse(e)
  }
}
