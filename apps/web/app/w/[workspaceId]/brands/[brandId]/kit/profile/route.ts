// What the brand's scans learned, for the Brand kit page, at /w/[workspace]/brands/[brand]/kit/profile: the brand's
// website, its brand profile and the site's fonts Dazbee doesn't have.
import { getBrandProfile } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  try {
    const view = await getBrandProfile(workspaceId, brandId, { signIn: false })
    return Response.json(view, { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
