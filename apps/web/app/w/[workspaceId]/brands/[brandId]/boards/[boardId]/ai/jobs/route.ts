// Starts a Board AI flow job (round, more-like-this, try-again, refine, resize) at .../boards/[board]/ai/jobs.
import { StartBoardAiJob } from '@dazbee/schema'

import { startBoardAiJob } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; boardId: string }> },
) {
  const { workspaceId, brandId, boardId } = await params
  const parsed = StartBoardAiJob.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  const result = await startBoardAiJob(workspaceId, brandId, boardId, parsed.data)
  if (result.ok) return Response.json(result.started, { status: 201 })
  return Response.json(
    { error: result.error, ...(result.refusal ? { refusal: result.refusal } : {}) },
    { status: result.status },
  )
}
