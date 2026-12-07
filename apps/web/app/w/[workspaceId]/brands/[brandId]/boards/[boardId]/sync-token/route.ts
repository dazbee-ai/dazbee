// Issues a short-lived WebSocket sync token for live Board collaboration at .../boards/[board]/sync-token.
import { apiErrorResponse, boardSyncToken } from '@/lib/server/projects.ts'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  try {
    return Response.json(await boardSyncToken(workspaceId, brandId, boardId), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
