// Reads a web page for a Board link card through the API: its title, site name and share picture.
import { ReadLinkCard } from '@dazbee/schema'

import { ApiFailure, readLinkCard } from '@/lib/server/api.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = ReadLinkCard.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Give a web link' }, { status: 400 })
  try {
    return Response.json(await readLinkCard(workspaceId, brandId, body.data))
  } catch (e) {
    if (e instanceof ApiFailure && e.status >= 400 && e.status < 500) {
      return Response.json({ error: e.message }, { status: e.status })
    }
    throw e
  }
}
