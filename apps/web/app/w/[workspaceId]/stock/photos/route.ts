// Searches free stock photos (Pixabay) for the editor's Free photos tab.
// Returns `{ available: false, source: 'Pixabay', photos: [] }` with status 200 when stock search is
// off (API 503) so the browser shows the clean unavailable state without a console error.
import { STOCK_SOURCE, StockSearch } from '@dazbee/schema'

import { ApiFailure, searchStockPhotos } from '@/lib/server/api.ts'

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params
  const url = new URL(request.url)
  const parsed = StockSearch.safeParse({
    q: url.searchParams.get('q') ?? '',
    orientation: url.searchParams.get('orientation') || undefined,
    colour: url.searchParams.get('colour') || undefined,
  })
  if (!parsed.success) return Response.json({ error: 'Enter search words for stock photos' }, { status: 400 })
  try {
    const results = await searchStockPhotos(workspaceId, parsed.data)
    return Response.json({ available: true, ...results }, { headers: { 'cache-control': 'private, max-age=60' } })
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 503) {
      return Response.json(
        { available: false, source: STOCK_SOURCE, photos: [] },
        { headers: { 'cache-control': 'private, max-age=60' } },
      )
    }
    if (e instanceof ApiFailure && (e.status === 400 || e.status === 403 || e.status === 429)) {
      return Response.json({ error: e.message }, { status: e.status })
    }
    throw e
  }
}
