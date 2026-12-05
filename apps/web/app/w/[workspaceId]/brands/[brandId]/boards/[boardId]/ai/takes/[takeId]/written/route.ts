// Marks an arrived AI call written into a Board Take at .../boards/[board]/ai/takes/[take]/written.
import { AiFrameWritten } from '@dazbee/schema'

import { apiErrorResponse, markBoardTakeWritten } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string; takeId: string }> },
) {
  const { workspaceId, brandId, boardId, takeId } = await params
  const parsed = AiFrameWritten.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    await markBoardTakeWritten(workspaceId, brandId, boardId, takeId, parsed.data)
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
