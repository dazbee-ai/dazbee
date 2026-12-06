'use server'

// What the brand's pages do to its designs and templates (#54, #159): each takes the workspace and
// the brand first, so a page binds them, and the page draws again with the change.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import {
  createDesign,
  deleteDesign,
  deleteTemplate,
  duplicateDesign,
  findDesign,
  renameDesign,
  renameTemplate,
  startFromTemplate,
} from '@/lib/server/api.ts'
import { listBoards, openProjectBoard, snapshotDesignToBoard, updateDesign } from '@/lib/server/projects.ts'

/** The name a rename form sends, trimmed to what the API takes. */
const nameOf = (form: FormData) =>
  String(form.get('name') ?? '')
    .trim()
    .slice(0, 120)

const changed = (workspaceId: string, brandId: string) => revalidatePath(brandPath(workspaceId, brandId), 'layout')

/** Starts a design from a template: the brand's own copy, with fresh ids. */
export async function startTemplate(workspaceId: string, brandId: string, templateId: string) {
  const design = await startFromTemplate(workspaceId, brandId, templateId)
  redirect(brandPath(workspaceId, brandId, 'designs', design.id))
}

export async function renameDesignAction(workspaceId: string, brandId: string, designId: string, form: FormData) {
  const name = nameOf(form)
  if (name) await renameDesign(workspaceId, brandId, designId, name)
  changed(workspaceId, brandId)
}

export async function duplicateDesignAction(workspaceId: string, brandId: string, designId: string) {
  await duplicateDesign(workspaceId, brandId, designId)
  changed(workspaceId, brandId)
}

export async function deleteDesignAction(workspaceId: string, brandId: string, designId: string) {
  await deleteDesign(workspaceId, brandId, designId)
  changed(workspaceId, brandId)
}

export async function renameTemplateAction(workspaceId: string, brandId: string, templateId: string, form: FormData) {
  const name = nameOf(form)
  if (name) await renameTemplate(workspaceId, brandId, templateId, name)
  changed(workspaceId, brandId)
}

export async function deleteTemplateAction(workspaceId: string, brandId: string, templateId: string) {
  await deleteTemplate(workspaceId, brandId, templateId)
  changed(workspaceId, brandId)
}

/** Creates a blank editable design inside a project and opens it in the editor. */
export async function createProjectDesignAction(
  workspaceId: string,
  brandId: string,
  projectId: string,
  defaultName: string,
) {
  const design = await createDesign(workspaceId, brandId, defaultName, undefined, projectId)
  changed(workspaceId, brandId)
  redirect(brandPath(workspaceId, brandId, 'designs', design.id))
}

/** Creates a blank Draft design and opens it in the editor. */
export async function startDesignAction(workspaceId: string, brandId: string, name: string) {
  const design = await createDesign(workspaceId, brandId, name)
  changed(workspaceId, brandId)
  redirect(brandPath(workspaceId, brandId, 'designs', design.id))
}

/** Moves a design into a project, or out to Drafts with null. */
export async function moveDesignAction(
  workspaceId: string,
  brandId: string,
  designId: string,
  projectId: string | null,
) {
  await updateDesign(workspaceId, brandId, designId, { projectId })
  changed(workspaceId, brandId)
}

/**
 * Snapshots a design's cover frame onto the board of the project it is in now: updating the take it
 * last put there, in its section, or as a new section titled `sectionTitle`. Gives back the board's
 * address.
 */
export async function snapshotDesignAction(
  workspaceId: string,
  brandId: string,
  designId: string,
  how: { update: boolean; sectionTitle: string },
) {
  const found = await findDesign(workspaceId, brandId, designId)
  const projectId = found?.design.projectId
  if (!projectId) throw new Error('This design is not in a project')
  const [listed] = await listBoards(workspaceId, brandId, { projectId })
  const boardId = listed?.id ?? (await openProjectBoard(workspaceId, brandId, projectId))?.id
  if (!boardId) throw new Error('This project has no board')
  await snapshotDesignToBoard(workspaceId, brandId, boardId, {
    designId,
    sectionTitle: how.sectionTitle,
    ...(how.update && { update: true as const }),
  })
  changed(workspaceId, brandId)
  return boardPath(workspaceId, brandId, boardId)
}
