// Design rename or project assignment (move into/out of a Project) at .../designs/[design]/data.
import { UpdateDesign } from '@dazbee/schema'

import { apiErrorResponse, updateDesign } from '@/lib/server/projects.ts'

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; designId: string }> },
) {
  const { workspaceId, brandId, designId } = await params
  const parsed = UpdateDesign.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await updateDesign(workspaceId, brandId, designId, parsed.data, { signIn: false }))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
