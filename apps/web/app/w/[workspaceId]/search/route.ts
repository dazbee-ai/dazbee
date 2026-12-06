// Read-only workspace search BFF endpoint at `/w/[workspaceId]/search`.
import { SearchQuery } from '@dazbee/schema'

import { apiErrorResponse } from '@/lib/server/projects.ts'
import { searchWorkspace } from '@/lib/server/search.ts'

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params
  const url = new URL(request.url)
  const parsed = SearchQuery.safeParse({
    q: url.searchParams.get('q'),
    brandId: url.searchParams.get('brandId') || undefined,
    limit: url.searchParams.get('limit') || undefined,
  })
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await searchWorkspace(workspaceId, parsed.data), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
