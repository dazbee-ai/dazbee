// Brand boards list & creation at /w/[workspace]/brands/[brand]/boards.
import { CreateBoard } from '@dazbee/schema'

import { apiErrorResponse, createBoard, listBoards } from '@/lib/server/projects.ts'

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const url = new URL(request.url)
  const drafts = url.searchParams.get('drafts') === 'true'
  const projectId = url.searchParams.get('projectId') ?? undefined
  try {
    return Response.json(
      await listBoards(workspaceId, brandId, drafts ? { drafts: true } : projectId ? { projectId } : {}, {
        signIn: false,
      }),
      { headers: { 'cache-control': 'private, no-store' } },
    )
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const parsed = CreateBoard.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await createBoard(workspaceId, brandId, parsed.data, { signIn: false }), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
