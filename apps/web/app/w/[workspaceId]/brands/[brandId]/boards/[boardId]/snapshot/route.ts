// Snapshots an Editor frame onto a Board as a new flat Take at .../boards/[board]/snapshot.
import { BoardSnapshotFromDesign } from '@dazbee/schema'

import { apiErrorResponse, snapshotDesignToBoard } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const parsed = BoardSnapshotFromDesign.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await snapshotDesignToBoard(workspaceId, brandId, boardId, parsed.data, { signIn: false }), {
      status: 201,
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
