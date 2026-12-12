// Single asset folder BFF: rename/move a folder (PATCH) or safely delete it (DELETE).
import { UpdateAssetFolder } from '@dazbee/schema'

import { deleteAssetFolder, updateAssetFolder } from '@/lib/server/asset-folders.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; folderId: string }> },
) {
  const { workspaceId, brandId, folderId } = await params
  const parsed = UpdateAssetFolder.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await updateAssetFolder(workspaceId, brandId, folderId, parsed.data, { signIn: false }))
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; folderId: string }> },
) {
  const { workspaceId, brandId, folderId } = await params
  try {
    await deleteAssetFolder(workspaceId, brandId, folderId, { signIn: false })
    return new Response(null, { status: 204 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
