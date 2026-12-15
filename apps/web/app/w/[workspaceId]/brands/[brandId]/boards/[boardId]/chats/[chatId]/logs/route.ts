// Records a board-side action log entry into a Board chat.
import { LogBoardChatAction } from '@dazbee/schema'

import { logBoardChatAction } from '@/lib/server/board-chat.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string; chatId: string }> },
) {
  const { workspaceId, brandId, boardId, chatId } = await params
  const raw: unknown = await request.json().catch(() => null)
  const parsed = LogBoardChatAction.safeParse(raw)
  if (!parsed.success) return Response.json({ error: 'Invalid chat log entry' }, { status: 400 })
  try {
    return Response.json(await logBoardChatAction(workspaceId, brandId, boardId, chatId, parsed.data), {
      status: 201,
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
