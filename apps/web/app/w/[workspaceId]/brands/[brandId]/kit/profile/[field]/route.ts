// One field of the brand profile, at /w/[workspace]/brands/[brand]/kit/profile/[field]: the person's edit stored,
// and dropped again, so the field reads what the latest scan found. Each answers the profile as it then is.
import { EditProfileField } from '@dazbee/schema'

import { editBrandProfile } from '@/lib/server/brand-scan.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

type Params = { params: Promise<{ workspaceId: string; brandId: string; field: string }> }

export async function PUT(request: Request, { params }: Params) {
  const { workspaceId, brandId, field } = await params
  const input = EditProfileField.safeParse(await request.json().catch(() => null))
  if (!input.success || input.data.value === undefined)
    return Response.json({ error: 'Give the field’s value' }, { status: 400 })
  try {
    return Response.json(await editBrandProfile(workspaceId, brandId, field, input.data.value))
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const { workspaceId, brandId, field } = await params
  try {
    return Response.json(await editBrandProfile(workspaceId, brandId, field, undefined))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
