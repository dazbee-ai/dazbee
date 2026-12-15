// Sends a message into a Board chat, routing and executing any picture tool immediately (Q29 = NO).
import { SendBoardChatMessage } from '@dazbee/schema'

import { sendBoardChatMessage } from '@/lib/server/board-chat.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string; chatId: string }> },
) {
  const { workspaceId, brandId, boardId, chatId } = await params
  const raw: unknown = await request.json().catch(() => null)
  const parsed = SendBoardChatMessage.safeParse(raw)
  if (!parsed.success) return Response.json({ error: 'Invalid chat message' }, { status: 400 })
  try {
    const result = await sendBoardChatMessage(workspaceId, brandId, boardId, chatId, parsed.data)
    if (result.ok) return Response.json(result.data, { status: 201 })
    return Response.json(result.refusal ? { error: result.error, refusal: result.refusal } : { error: result.error }, {
      status: result.status,
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
