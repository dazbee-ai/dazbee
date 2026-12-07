// Fills the brand's kit again from its website, at /w/[workspace]/brands/[brand]/kit/from-website, for
// the Brand kit page's Read from website. A refusal the API gives (a bad address, too many reads, a
// site it couldn't read) answers with its words and status.
import { BrandFromWebsite } from '@dazbee/schema'

import { kitFromWebsite } from '@/lib/server/api.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const input = BrandFromWebsite.safeParse(await request.json().catch(() => null))
  if (!input.success)
    return Response.json({ error: input.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  try {
    return Response.json(await kitFromWebsite(workspaceId, brandId, input.data, { signIn: false }))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
