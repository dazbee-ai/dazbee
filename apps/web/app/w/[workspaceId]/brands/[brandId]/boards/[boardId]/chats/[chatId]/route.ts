// Loads one Board chat's full message history.
import { getBoardChat } from '@/lib/server/board-chat.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string; chatId: string }> },
) {
  const { workspaceId, brandId, boardId, chatId } = await params
  try {
    return Response.json(await getBoardChat(workspaceId, brandId, boardId, chatId), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
