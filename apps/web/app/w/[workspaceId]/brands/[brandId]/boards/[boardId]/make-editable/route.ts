// Promotes one or more Board Takes into an editable Design at .../boards/[board]/make-editable.
import { BoardMakeEditable } from '@dazbee/schema'

import { apiErrorResponse, makeEditableFromBoard } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const parsed = BoardMakeEditable.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await makeEditableFromBoard(workspaceId, brandId, boardId, parsed.data), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
