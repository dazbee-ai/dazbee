// CSV upload route at /w/[workspaceId]/brands/[brandId]/feeds/import-csv.
import { ImportFeedCsv } from '@dazbee/schema'

import { feedRouteFailure, importFeedCsv } from '@/lib/server/feeds-api.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const parsed = ImportFeedCsv.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  try {
    return Response.json(await importFeedCsv(workspaceId, brandId, parsed.data), { status: 201 })
  } catch (e) {
    return feedRouteFailure(e, [400, 403, 404, 503])
  }
}
