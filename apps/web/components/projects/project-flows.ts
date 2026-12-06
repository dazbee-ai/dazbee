// The decisions behind the Projects page and the project page, kept out of React state so each can
// be tested: whether the New project dialog is open as `?new=1` comes and goes, the address once the
// dialog closes, which projects a tab shows from what the page was given, reference pictures uploaded
// one by one, and the project page's counts line.
import type { ProjectSummary } from '@dazbee/schema'

import { counted, designCount, format, type Locale, type Messages } from '@/lib/i18n/index.ts'

/** What the Projects page knows of the New project dialog: whether `?new=1` was last seen, and whether it is open. */
export interface NewProjectAsk {
  asked: boolean
  open: boolean
}

/** The address's parameter that opens the New project dialog, as the sidebar's New project sets it. */
export const NEW_PROJECT_PARAM = 'new'

/**
 * The dialog's state once the page sees `startNew` (whether `?new=1` is in the address): it opens
 * each time `?new=1` arrives, for someone who may make projects, even on a page already open.
 */
export function askNewProject(state: NewProjectAsk, startNew: boolean, canEdit: boolean): NewProjectAsk {
  if (startNew === state.asked) return state
  return { asked: startNew, open: state.open || (startNew && canEdit) }
}

/** The address's query once the dialog closes: `?new=1` gone, every other parameter kept. */
export function withoutNewProject(search: string): string {
  const params = new URLSearchParams(search)
  params.delete(NEW_PROJECT_PARAM)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/**
 * The projects a tab shows, read from what the page was given each time it renders (so a refresh
 * after an archive moves the project), matching `query` in name or brief, sorted by `sort`.
 */
export function visibleProjects(
  lists: { active: readonly ProjectSummary[]; archived: readonly ProjectSummary[] },
  tab: 'active' | 'archived',
  query: string,
  sort: 'recent' | 'name',
  locale: string,
): ProjectSummary[] {
  const q = query.trim().toLowerCase()
  const list = lists[tab]
  const found = q
    ? list.filter((item) => item.name.toLowerCase().includes(q) || item.brief.toLowerCase().includes(q))
    : list
  return [...found].sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name, locale) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  )
}

/**
 * Uploads `files` one at a time, at most `room` of them, telling `onAdded` of each picture as it
 * lands. A picture that fails is skipped and the rest still go up. Gives back the ids that landed
 * and whether any failed.
 */
export async function uploadEach(
  files: readonly File[],
  room: number,
  upload: (file: File) => Promise<{ id: string }>,
  onAdded: (id: string) => void = () => {},
): Promise<{ added: string[]; failed: boolean }> {
  const added: string[] = []
  let failed = false
  for (const file of files.slice(0, Math.max(0, room))) {
    try {
      const { id } = await upload(file)
      added.push(id)
      onAdded(id)
    } catch {
      failed = true
    }
  }
  return { added, failed }
}

/**
 * What the Projects page shows in place of an empty tab: the first-run screen only for a brand with
 * no project at all, a word that every project is archived when only archived ones are left, else
 * the tab's own empty line (or the search's).
 */
export function projectsEmpty(
  tab: 'active' | 'archived',
  counts: { active: number; archived: number },
  searching: boolean,
  canEdit: boolean,
): 'first' | 'search' | 'archived' | 'allArchived' | 'active' {
  if (searching) return 'search'
  if (tab === 'archived') return 'archived'
  if (counts.archived > 0) return 'allArchived'
  return canEdit ? 'first' : 'active'
}

/** The project page's counts line under its name: designs, boards and reference pictures, as the mock writes it. */
export function projectMetaLine(
  locale: Locale,
  t: Messages,
  project: Pick<ProjectSummary, 'boardId' | 'attachmentAssetIds'>,
  designs: number,
): string {
  return format(t.projects.hub.metaLine, {
    designs: designCount(locale, t, designs),
    boards: counted(locale, t.projects.boardCount, project.boardId ? 1 : 0),
    refs: counted(locale, t.projects.referenceCount, project.attachmentAssetIds.length),
  })
}
