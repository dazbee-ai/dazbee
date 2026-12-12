// Brand asset folders BFF: lists the nested folder + auto-folder tree and creates folders.
import { CreateAssetFolder } from '@dazbee/schema'

import { createAssetFolder, listAssetFolders } from '@/lib/server/asset-folders.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  try {
    return Response.json(await listAssetFolders(workspaceId, brandId, { signIn: false }), {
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
  const parsed = CreateAssetFolder.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await createAssetFolder(workspaceId, brandId, parsed.data, { signIn: false }), {
      status: 201,
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
