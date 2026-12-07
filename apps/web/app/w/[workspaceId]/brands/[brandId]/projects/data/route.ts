// Brand projects list & creation at /w/[workspace]/brands/[brand]/projects/data.
import { CreateProject } from '@dazbee/schema'

import { apiErrorResponse, createProject, getProjects } from '@/lib/server/projects.ts'

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const raw = new URL(request.url).searchParams.get('archived')
  const archived = raw === 'true' || raw === 'all' ? raw : 'false'
  try {
    return Response.json(await getProjects(workspaceId, brandId, archived, { signIn: false }), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const parsed = CreateProject.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await createProject(workspaceId, brandId, parsed.data, { signIn: false }), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
