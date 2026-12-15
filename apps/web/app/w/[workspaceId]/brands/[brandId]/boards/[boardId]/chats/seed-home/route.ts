// Seeds a Board's active chat when a round starts from the Home brief.
import { SeedBoardChatFromHome } from '@dazbee/schema'

import { seedBoardChatFromHome } from '@/lib/server/board-chat.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const raw: unknown = await request.json().catch(() => null)
  const parsed = SeedBoardChatFromHome.safeParse(raw)
  if (!parsed.success) return Response.json({ error: 'Invalid home seed payload' }, { status: 400 })
  try {
    return Response.json(await seedBoardChatFromHome(workspaceId, brandId, boardId, parsed.data), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
