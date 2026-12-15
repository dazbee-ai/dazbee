// One of the brand's accounts, at /w/[workspace]/brands/[brand]/kit/accounts/[kind]: the person's correction stored,
// and a Refresh started under the day's limits; it answers the accounts and the Refresh, or why none started.
import { CorrectAccount } from '@dazbee/schema'

import { correctAccount } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; kind: string }> },
) {
  const { workspaceId, brandId, kind } = await params
  const input = CorrectAccount.safeParse(await request.json().catch(() => null))
  if (!input.success) return Response.json({ error: 'Give the account’s link' }, { status: 400 })
  try {
    return Response.json(await correctAccount(workspaceId, brandId, kind, input.data.link))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
