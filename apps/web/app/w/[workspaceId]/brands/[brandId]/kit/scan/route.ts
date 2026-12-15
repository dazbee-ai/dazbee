// The brand's scan, at /w/[workspace]/brands/[brand]/kit/scan: its latest scan stage by stage, and a new one started.
// A refused start answers the API's refusal and when the next scan may start.
import { BrandScanRefused } from '@dazbee/schema'

import { ApiFailure } from '@/lib/server/api.ts'
import { getBrandScan, startBrandScan } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

type Params = { params: Promise<{ workspaceId: string; brandId: string }> }

export async function GET(_request: Request, { params }: Params) {
  const { workspaceId, brandId } = await params
  try {
    const status = await getBrandScan(workspaceId, brandId, { signIn: false })
    return Response.json(status, { headers: { 'cache-control': 'private, no-store' } })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function POST(_request: Request, { params }: Params) {
  const { workspaceId, brandId } = await params
  try {
    return Response.json(await startBrandScan(workspaceId, brandId), { status: 201 })
  } catch (e) {
    const refused = e instanceof ApiFailure ? BrandScanRefused.safeParse(e.body) : null
    if (e instanceof ApiFailure && refused?.success) return Response.json(refused.data, { status: e.status })
    return apiErrorResponse(e)
  }
}
