// Saves a stock photo into the brand's asset library so the editor can place it.
import { AddStockPhoto } from '@dazbee/schema'

import { addStockPhoto, ApiFailure } from '@/lib/server/api.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = AddStockPhoto.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Invalid stock photo id' }, { status: 400 })
  try {
    return Response.json(await addStockPhoto(workspaceId, brandId, body.data), { status: 201 })
  } catch (e) {
    if (
      e instanceof ApiFailure &&
      (e.status === 400 || e.status === 403 || e.status === 404 || e.status === 429 || e.status === 503)
    ) {
      return Response.json({ error: e.message }, { status: e.status })
    }
    throw e
  }
}
