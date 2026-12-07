// Reads a web page for a Board link card through the API: its title, site name and share picture.
import { ReadLinkCard } from '@dazbee/schema'

import { readLinkCard } from '@/lib/server/api.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const body = ReadLinkCard.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Give a web link' }, { status: 400 })
  try {
    return Response.json(await readLinkCard(workspaceId, brandId, body.data, { signIn: false }))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
