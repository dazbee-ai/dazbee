// Single project read, update (rename, brief, attachments, archive) and delete at .../projects/[project]/data.
import { UpdateProject } from '@dazbee/schema'

import { apiErrorResponse, deleteProject, findProject, updateProject } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; projectId: string }> },
) {
  const { workspaceId, brandId, projectId } = await params
  try {
    const project = await findProject(workspaceId, brandId, projectId, { signIn: false })
    return project
      ? Response.json(project, { headers: { 'cache-control': 'private, no-store' } })
      : Response.json({ error: 'No such project' }, { status: 404 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; projectId: string }> },
) {
  const { workspaceId, brandId, projectId } = await params
  const parsed = UpdateProject.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await updateProject(workspaceId, brandId, projectId, parsed.data, { signIn: false }))
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; projectId: string }> },
) {
  const { workspaceId, brandId, projectId } = await params
  try {
    await deleteProject(workspaceId, brandId, projectId, { signIn: false })
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
