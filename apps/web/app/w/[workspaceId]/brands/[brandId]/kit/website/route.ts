// The brand's website, at /w/[workspace]/brands/[brand]/kit/website: saved for the Brand kit page's first scan.
import { SetBrandWebsite } from '@dazbee/schema'

import { setBrandWebsite } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function PUT(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const input = SetBrandWebsite.safeParse(await request.json().catch(() => null))
  if (!input.success) return Response.json({ error: 'Give the brand’s website, such as example.com' }, { status: 400 })
  try {
    return Response.json(await setBrandWebsite(workspaceId, brandId, input.data.website))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
