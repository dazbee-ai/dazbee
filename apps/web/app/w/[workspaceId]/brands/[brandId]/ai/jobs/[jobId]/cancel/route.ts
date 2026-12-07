// Cancels an active AI job belonging to this brand at .../brands/[brand]/ai/jobs/[job]/cancel.
import { apiErrorResponse, cancelBrandAiJob } from '@/lib/server/projects.ts'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string; jobId: string }> },
) {
  const { workspaceId, brandId, jobId } = await params
  try {
    return Response.json(await cancelBrandAiJob(workspaceId, brandId, jobId))
  } catch (e) {
    return apiErrorResponse(e)
  }
}
