// Polls a Board's AI takes, jobs, briefs and refines at .../boards/[board]/ai.
import { apiErrorResponse, boardAi } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  try {
    return Response.json(await boardAi(workspaceId, brandId, boardId), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
