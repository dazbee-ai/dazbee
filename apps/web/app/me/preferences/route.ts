// The signed-in person's notification preferences at /me/preferences.
import { UpdateNotificationPreferences } from '@dazbee/schema'

import { apiErrorResponse, getNotificationPreferences, updateNotificationPreferences } from '@/lib/server/projects.ts'

export async function GET() {
  try {
    return Response.json(await getNotificationPreferences({ signIn: false }), {
      headers: { 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function PATCH(request: Request) {
  const parsed = UpdateNotificationPreferences.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  }
  try {
    return Response.json(await updateNotificationPreferences(parsed.data))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
