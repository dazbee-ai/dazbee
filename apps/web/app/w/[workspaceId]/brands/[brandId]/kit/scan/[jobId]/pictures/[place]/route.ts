// A picture the brand's scan shows as it plays, at /w/[workspace]/brands/[brand]/kit/scan/[job]/pictures/[place]: the
// API's scaled-down copy, passed through so the browser needs no storage address or credentials.
import { scanPicture } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

type Params = { params: Promise<{ workspaceId: string; brandId: string; jobId: string; place: string }> }

export async function GET(_request: Request, { params }: Params) {
  const { workspaceId, brandId, jobId, place } = await params
  try {
    const picture = await scanPicture(workspaceId, brandId, jobId, place)
    if (!picture) return new Response('No such picture', { status: 404 })
    return new Response(picture.bytes.slice().buffer, {
      headers: {
        'content-type': picture.type,
        // A scan's picture never changes, but whether this viewer may see it can.
        'cache-control': 'private, max-age=3600',
      },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
