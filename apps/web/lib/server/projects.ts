// Server-only API calls for Projects, Boards, Board AI, Recents, Design updates, and Notification
// Preferences (ADR-0026). Every response is parsed through its `@dazbee/schema` contract.
import 'server-only'

import { z } from 'zod'

import {
  type AiFrameWritten,
  AiJobCancelled,
  type AiJobRefusal,
  AiJobRefused,
  AiJobStarted,
  BoardAi,
  type BoardMakeEditable,
  type BoardSnapshotFromDesign,
  BoardSummary,
  type CreateBoard,
  type CreateProject,
  DesignSummary,
  MakeEditableResult,
  NotificationPreferences,
  OpenedBoard,
  ProjectSummary,
  RecentItem,
  type StartBoardAiJob,
  SyncToken,
  type UpdateDesign,
  type UpdateNotificationPreferences,
  type UpdateProject,
} from '@dazbee/schema'

import { ApiFailure, brandRoot, call, type CallOptions } from './api.ts'

/** Result of starting a Board AI job: either its id or the API's structured refusal. */
export type BoardJobStart =
  { ok: true; started: AiJobStarted } | { ok: false; status: number; error: string; refusal: AiJobRefusal | null }

/** Snapshot result returned by `POST .../boards/:boardId/snapshot`. */
export const BoardSnapshotResult = z.object({
  takeId: z.string().min(1),
  assetId: z.string().min(1),
  board: OpenedBoard,
})
export type BoardSnapshotResult = z.infer<typeof BoardSnapshotResult>

/** Converts expected 4xx/503 `ApiFailure`s into JSON `Response`s for Next.js proxy routes. */
export function apiErrorResponse(error: unknown): Response {
  if (error instanceof ApiFailure && ((error.status >= 400 && error.status < 500) || error.status === 503)) {
    return Response.json({ error: error.message }, { status: error.status })
  }
  throw error
}

export const getProjects = (
  workspaceId: string,
  brandId: string,
  archived: 'false' | 'true' | 'all' = 'false',
  options?: CallOptions,
) =>
  call(
    ProjectSummary.array(),
    `${brandRoot(workspaceId, brandId)}/projects${archived === 'false' ? '' : `?archived=${archived}`}`,
    undefined,
    options,
  )

export async function findProject(workspaceId: string, brandId: string, projectId: string, options?: CallOptions) {
  try {
    return await call(ProjectSummary, projectApiPath(workspaceId, brandId, projectId), undefined, options)
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 404) return null
    throw e
  }
}

export const createProject = (workspaceId: string, brandId: string, input: CreateProject, options?: CallOptions) =>
  call(ProjectSummary, `${brandRoot(workspaceId, brandId)}/projects`, { method: 'POST', body: input }, options)

export const updateProject = (
  workspaceId: string,
  brandId: string,
  projectId: string,
  input: UpdateProject,
  options?: CallOptions,
) => call(ProjectSummary, projectApiPath(workspaceId, brandId, projectId), { method: 'PATCH', body: input }, options)

export const deleteProject = (workspaceId: string, brandId: string, projectId: string, options?: CallOptions) =>
  call(z.null(), projectApiPath(workspaceId, brandId, projectId), { method: 'DELETE' }, options)

export async function openProjectBoard(workspaceId: string, brandId: string, projectId: string, options?: CallOptions) {
  try {
    return await call(OpenedBoard, `${projectApiPath(workspaceId, brandId, projectId)}/board`, undefined, options)
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 404) return null
    throw e
  }
}

export const listBoards = (
  workspaceId: string,
  brandId: string,
  filter?: { projectId?: string; drafts?: boolean },
  options?: CallOptions,
) => {
  const query = new URLSearchParams()
  if (filter?.drafts) query.set('drafts', 'true')
  else if (filter?.projectId) query.set('projectId', filter.projectId)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return call(BoardSummary.array(), `${brandRoot(workspaceId, brandId)}/boards${suffix}`, undefined, options)
}

export async function findBoard(workspaceId: string, brandId: string, boardId: string, options?: CallOptions) {
  try {
    return await call(OpenedBoard, boardApiPath(workspaceId, brandId, boardId), undefined, options)
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 404) return null
    throw e
  }
}

export const createBoard = (workspaceId: string, brandId: string, input: CreateBoard, options?: CallOptions) =>
  call(OpenedBoard, `${brandRoot(workspaceId, brandId)}/boards`, { method: 'POST', body: input }, options)

export const boardSyncToken = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  options: CallOptions = { signIn: false },
) => call(SyncToken, `${boardApiPath(workspaceId, brandId, boardId)}/sync-token`, { method: 'POST', body: {} }, options)

export const makeEditableFromBoard = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  input: BoardMakeEditable,
  options: CallOptions = { signIn: false },
) =>
  call(
    MakeEditableResult,
    `${boardApiPath(workspaceId, brandId, boardId)}/make-editable`,
    { method: 'POST', body: input },
    options,
  )

export const snapshotDesignToBoard = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  input: BoardSnapshotFromDesign,
  options?: CallOptions,
) =>
  call(
    BoardSnapshotResult,
    `${boardApiPath(workspaceId, brandId, boardId)}/snapshot`,
    { method: 'POST', body: input },
    options,
  )

export const boardAi = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  options: CallOptions = { signIn: false },
) => call(BoardAi, `${boardApiPath(workspaceId, brandId, boardId)}/ai`, undefined, options)

export async function startBoardAiJob(
  workspaceId: string,
  brandId: string,
  boardId: string,
  input: StartBoardAiJob,
  options: CallOptions = { signIn: false },
): Promise<BoardJobStart> {
  try {
    const started = await call(
      AiJobStarted,
      `${boardApiPath(workspaceId, brandId, boardId)}/ai/jobs`,
      { method: 'POST', body: input },
      options,
    )
    return { ok: true, started }
  } catch (e) {
    if (!(e instanceof ApiFailure) || (e.status >= 500 && e.status !== 503)) throw e
    const refusal = AiJobRefused.safeParse(e.body).data?.refusal ?? null
    return { ok: false, status: e.status, error: e.message, refusal }
  }
}

export const markBoardTakeWritten = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  takeId: string,
  written: AiFrameWritten,
  options: CallOptions = { signIn: false },
) =>
  call(
    z.null(),
    `${boardApiPath(workspaceId, brandId, boardId)}/ai/takes/${encodeURIComponent(takeId)}/written`,
    { method: 'POST', body: written },
    options,
  )

export const cancelBrandAiJob = (
  workspaceId: string,
  brandId: string,
  jobId: string,
  options: CallOptions = { signIn: false },
) =>
  call(
    AiJobCancelled,
    `${brandRoot(workspaceId, brandId)}/ai/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST', body: {} },
    options,
  )

export const listRecents = (
  workspaceId: string,
  brandId: string,
  filter?: { kind?: 'all' | 'designs' | 'boards'; projectId?: string; drafts?: boolean },
  options?: CallOptions,
) => {
  const query = new URLSearchParams()
  if (filter?.kind && filter.kind !== 'all') query.set('kind', filter.kind)
  if (filter?.drafts) query.set('drafts', 'true')
  else if (filter?.projectId) query.set('projectId', filter.projectId)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return call(RecentItem.array(), `${brandRoot(workspaceId, brandId)}/recents${suffix}`, undefined, options)
}

export const updateDesign = (
  workspaceId: string,
  brandId: string,
  designId: string,
  input: UpdateDesign,
  options?: CallOptions,
) =>
  call(
    DesignSummary,
    `${brandRoot(workspaceId, brandId)}/designs/${encodeURIComponent(designId)}`,
    { method: 'PATCH', body: input },
    options,
  )

export const getNotificationPreferences = (options?: CallOptions) =>
  call(NotificationPreferences, '/me/preferences', undefined, options)

export const updateNotificationPreferences = (
  input: UpdateNotificationPreferences,
  options: CallOptions = { signIn: false },
) => call(NotificationPreferences, '/me/preferences', { method: 'PATCH', body: input }, options)

function projectApiPath(workspaceId: string, brandId: string, projectId: string) {
  return `${brandRoot(workspaceId, brandId)}/projects/${encodeURIComponent(projectId)}`
}

function boardApiPath(workspaceId: string, brandId: string, boardId: string) {
  return `${brandRoot(workspaceId, brandId)}/boards/${encodeURIComponent(boardId)}`
}
