// Lists a Board Take's refine history at .../boards/[board]/ai/takes/[take]/refines.
import { apiErrorResponse, boardTakeRefines } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string; takeId: string }> },
) {
  const { workspaceId, brandId, boardId, takeId } = await params
  try {
    return Response.json(await boardTakeRefines(workspaceId, brandId, boardId, takeId), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
