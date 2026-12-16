// The brand's looks, for the Brand kit page, at /w/[workspace]/brands/[brand]/kit/looks: its brand core and looks, and
// every design its scans kept, the removed ones too.
import { getKitLooks } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  try {
    const view = await getKitLooks(workspaceId, brandId, { signIn: false })
    return Response.json(view, { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return apiErrorResponse(e)
  }
}
