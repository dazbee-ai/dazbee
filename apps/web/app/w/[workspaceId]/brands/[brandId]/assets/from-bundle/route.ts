// Copies a bundled graphic from storage into the brand's asset library so the editor can place it.
import { AddBundledAsset } from '@dazbee/schema'

import { addBundledAsset } from '@/lib/server/api.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = AddBundledAsset.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Invalid bundled asset request' }, { status: 400 })
  try {
    return Response.json(await addBundledAsset(workspaceId, brandId, body.data, { signIn: false }), { status: 201 })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
