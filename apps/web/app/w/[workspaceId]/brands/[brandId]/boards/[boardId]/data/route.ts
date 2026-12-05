// Single board read, update (rename, move project, whole-content save) and delete at .../boards/[board]/data.
import { UpdateBoard } from '@dazbee/schema'

import { apiErrorResponse, deleteBoard, findBoard, updateBoard } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  try {
    const board = await findBoard(workspaceId, brandId, boardId)
    return board
      ? Response.json(board, { headers: { 'cache-control': 'private, no-store' } })
      : Response.json({ error: 'No such board' }, { status: 404 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const parsed = UpdateBoard.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await updateBoard(workspaceId, brandId, boardId, parsed.data))
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  try {
    await deleteBoard(workspaceId, brandId, boardId)
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
