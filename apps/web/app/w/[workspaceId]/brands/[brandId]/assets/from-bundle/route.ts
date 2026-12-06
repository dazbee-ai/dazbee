// Copies a bundled graphic from storage into the brand's asset library so the editor can place it.
import { AddBundledAsset } from '@dazbee/schema'

import { addBundledAsset, ApiFailure } from '@/lib/server/api.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = AddBundledAsset.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Invalid bundled asset request' }, { status: 400 })
  try {
    return Response.json(await addBundledAsset(workspaceId, brandId, body.data), { status: 201 })
  } catch (e) {
    if (e instanceof ApiFailure && e.status >= 400 && e.status < 500) {
      return Response.json({ error: e.message }, { status: e.status })
    }
    throw e
  }
}
