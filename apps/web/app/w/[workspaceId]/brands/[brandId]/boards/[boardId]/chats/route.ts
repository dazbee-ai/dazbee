// Lists a Board's chat history (GET) and creates a new chat thread (POST).
import { CreateBoardChat } from '@dazbee/schema'

import { createBoardChat, listBoardChats } from '@/lib/server/board-chat.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  try {
    return Response.json(await listBoardChats(workspaceId, brandId, boardId), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const raw: unknown = await request.json().catch(() => ({}))
  const parsed = CreateBoardChat.safeParse(raw ?? {})
  if (!parsed.success) return Response.json({ error: 'Invalid chat request' }, { status: 400 })
  try {
    return Response.json(await createBoardChat(workspaceId, brandId, boardId, parsed.data), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
