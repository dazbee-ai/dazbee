// Opens (or lazily creates for writers) a project's single Board at .../projects/[project]/board.
import { apiErrorResponse, openProjectBoard } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; projectId: string }> },
) {
  const { workspaceId, brandId, projectId } = await params
  try {
    const board = await openProjectBoard(workspaceId, brandId, projectId, { signIn: false })
    return board
      ? Response.json(board, { headers: { 'cache-control': 'private, no-store' } })
      : Response.json({ error: 'No board yet' }, { status: 404 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
