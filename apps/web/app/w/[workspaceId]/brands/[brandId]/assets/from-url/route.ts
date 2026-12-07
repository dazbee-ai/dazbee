// Adds an image to the brand's library by fetching an outside https link through the API.
import { AddAssetFromUrl } from '@dazbee/schema'

import { addAssetFromUrl, ApiFailure } from '@/lib/server/api.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = AddAssetFromUrl.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Enter a valid https image URL' }, { status: 400 })
  try {
    return Response.json(await addAssetFromUrl(workspaceId, brandId, body.data), { status: 201 })
  } catch (e) {
    if (e instanceof ApiFailure && e.status >= 400 && e.status < 500) {
      return Response.json({ error: e.message }, { status: e.status })
    }
    throw e
  }
}
