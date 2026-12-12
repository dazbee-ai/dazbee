// Pure filesystem navigation, breadcrumb, move-validation, and URL helpers for AssetBrowser.
import {
  type AssetFolderSummary,
  type AssetFolderTree,
  type AssetSummary,
  MAX_ASSET_FOLDER_DEPTH,
  type ProjectAssetFolderSummary,
} from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'
import type { AssetUploadOwner } from '@/lib/upload-asset.ts'

import type { AssetContext } from './asset-context.ts'

/** Any browsable location in the brand's asset filesystem. */
export type AssetLocation =
  | { kind: 'brand-root' }
  | { kind: 'projects-root' }
  | { kind: 'project-root'; projectId: string }
  | { kind: 'folder'; folderId: string }
  | { kind: 'ai' }
  | { kind: 'drafts' }

/** A target destination that accepts moved assets or moved folders. */
export type FolderDropTarget =
  | { kind: 'brand-root' }
  | { kind: 'project-root'; projectId: string }
  | { kind: 'folder'; folderId: string }

export interface BreadcrumbSegment {
  key: string
  label: string
  location: AssetLocation
  dropTarget?: FolderDropTarget | undefined
}

export interface FlattenedFolderTarget {
  key: string
  label: string
  depth: number
  target: FolderDropTarget
  isProject?: boolean
}

export const EMPTY_FOLDER_TREE: AssetFolderTree = {
  folders: [],
  projects: [],
  aiCount: 0,
  aiPreviewAssetIds: [],
  draftCount: 0,
  draftPreviewAssetIds: [],
}

/** Default initial location for an AssetBrowser surface. */
export function defaultLocationFor(context: AssetContext): AssetLocation {
  if (context.projectId) return { kind: 'project-root', projectId: context.projectId }
  if (context.designId || context.boardId) return { kind: 'drafts' }
  return { kind: 'brand-root' }
}

/** Reads an AssetLocation from URL query parameters on the Brand Assets page. */
export function locationFromSearchParams(params: {
  get(name: string): string | null
}): AssetLocation {
  const folder = params.get('folder')
  if (folder) return { kind: 'folder', folderId: folder }
  const project = params.get('project')
  if (project) return { kind: 'project-root', projectId: project }
  const view = params.get('view')
  if (view === 'projects') return { kind: 'projects-root' }
  if (view === 'ai') return { kind: 'ai' }
  if (view === 'drafts') return { kind: 'drafts' }
  return { kind: 'brand-root' }
}

/** Encodes an AssetLocation into URL search params for the Brand Assets page. */
export function locationToQueryString(location: AssetLocation, tree?: AssetFolderTree): string {
  const params = new URLSearchParams()
  if (location.kind === 'folder') {
    const folder = tree?.folders.find((f) => f.id === location.folderId)
    if (folder?.projectId) params.set('project', folder.projectId)
    params.set('folder', location.folderId)
  } else if (location.kind === 'project-root') {
    params.set('project', location.projectId)
  } else if (location.kind === 'projects-root') {
    params.set('view', 'projects')
  } else if (location.kind === 'ai') {
    params.set('view', 'ai')
  } else if (location.kind === 'drafts') {
    params.set('view', 'drafts')
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

/** Depth of a folder (1 = direct child of Brand root or Project root). */
export function depthOfFolder(tree: AssetFolderTree, folderId: string): number {
  const byId = new Map(tree.folders.map((f) => [f.id, f]))
  let depth = 0
  let cur: string | null = folderId
  const seen = new Set<string>()
  while (cur) {
    if (seen.has(cur)) break
    seen.add(cur)
    const row = byId.get(cur)
    if (!row) break
    depth++
    cur = row.parentId
  }
  return depth
}

/** Height of the subtree rooted at `folderId` (1 = leaf folder with no children). */
export function subtreeHeightOf(tree: AssetFolderTree, folderId: string): number {
  const childrenByParent = new Map<string, string[]>()
  for (const f of tree.folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }
  const walk = (id: string, seen = new Set<string>()): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    const children = childrenByParent.get(id) ?? []
    if (children.length === 0) return 1
    return 1 + Math.max(...children.map((c) => walk(c, seen)))
  }
  return walk(folderId)
}

export function descendantsOfFolder(tree: AssetFolderTree, folderId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const f of tree.folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }
  const out = new Set<string>()
  const stack = [...(childrenByParent.get(folderId) ?? [])]
  while (stack.length > 0) {
    const id = stack.pop()
    if (!id || out.has(id)) continue
    out.add(id)
    for (const child of childrenByParent.get(id) ?? []) stack.push(child)
  }
  return out
}

/** Whether a user can create a new subfolder at `location`. */
export function canCreateSubfolder(tree: AssetFolderTree, location: AssetLocation): boolean {
  if (location.kind === 'brand-root' || location.kind === 'project-root') return true
  if (location.kind === 'folder') {
    const exists = tree.folders.some((f) => f.id === location.folderId)
    return exists && depthOfFolder(tree, location.folderId) < MAX_ASSET_FOLDER_DEPTH
  }
  return false
}

/** Whether `sourceFolderId` can be moved to `target` without cycles, no-ops, or exceeding max depth. */
export function canMoveFolderTo(tree: AssetFolderTree, sourceFolderId: string, target: FolderDropTarget): boolean {
  const source = tree.folders.find((f) => f.id === sourceFolderId)
  if (!source) return false
  if (target.kind === 'brand-root') {
    return source.parentId !== null || source.projectId !== null
  }
  if (target.kind === 'project-root') {
    return source.parentId !== null || source.projectId !== target.projectId
  }
  if (target.folderId === sourceFolderId) return false
  if (source.parentId === target.folderId) return false
  if (descendantsOfFolder(tree, sourceFolderId).has(target.folderId)) return false
  const newDepth = depthOfFolder(tree, target.folderId) + subtreeHeightOf(tree, sourceFolderId)
  return newDepth <= MAX_ASSET_FOLDER_DEPTH
}

/** Direct user subfolders of `location`. */
export function subfoldersOf(tree: AssetFolderTree, location: AssetLocation): AssetFolderSummary[] {
  if (location.kind === 'brand-root') {
    return tree.folders.filter((f) => f.projectId === null && f.parentId === null)
  }
  if (location.kind === 'project-root') {
    return tree.folders.filter((f) => f.projectId === location.projectId && f.parentId === null)
  }
  if (location.kind === 'folder') {
    return tree.folders.filter((f) => f.parentId === location.folderId)
  }
  return []
}

/** Active projects (plus archived projects that still have assets or folders) shown in Projects auto-folder. */
export function visibleProjectFolders(tree: AssetFolderTree): ProjectAssetFolderSummary[] {
  return tree.projects.filter((p) => !p.archived || p.assetCount > 0 || p.subfolderCount > 0)
}

/** Parent location when pressing Back/Up from a nested location. */
export function parentLocationOf(tree: AssetFolderTree, location: AssetLocation): AssetLocation | null {
  if (location.kind === 'brand-root') return null
  if (location.kind === 'projects-root' || location.kind === 'ai' || location.kind === 'drafts') {
    return { kind: 'brand-root' }
  }
  if (location.kind === 'project-root') {
    return { kind: 'projects-root' }
  }
  const folder = tree.folders.find((f) => f.id === location.folderId)
  if (!folder) return { kind: 'brand-root' }
  if (folder.parentId) return { kind: 'folder', folderId: folder.parentId }
  if (folder.projectId) return { kind: 'project-root', projectId: folder.projectId }
  return { kind: 'brand-root' }
}

/** Ordered clickable breadcrumb trail from Assets root to `location`. */
export function breadcrumbsOf(
  tree: AssetFolderTree,
  location: AssetLocation,
  labels: { root: string; projects: string; ai: string; drafts: string },
): BreadcrumbSegment[] {
  const rootSeg: BreadcrumbSegment = {
    key: 'brand-root',
    label: labels.root,
    location: { kind: 'brand-root' },
    dropTarget: { kind: 'brand-root' },
  }
  if (location.kind === 'brand-root') return [rootSeg]
  if (location.kind === 'projects-root') {
    return [rootSeg, { key: 'projects-root', label: labels.projects, location: { kind: 'projects-root' } }]
  }
  if (location.kind === 'ai') {
    return [rootSeg, { key: 'ai', label: labels.ai, location: { kind: 'ai' } }]
  }
  if (location.kind === 'drafts') {
    return [rootSeg, { key: 'drafts', label: labels.drafts, location: { kind: 'drafts' } }]
  }
  if (location.kind === 'project-root') {
    const project = tree.projects.find((p) => p.projectId === location.projectId)
    return [
      rootSeg,
      { key: 'projects-root', label: labels.projects, location: { kind: 'projects-root' } },
      {
        key: `project-${location.projectId}`,
        label: project?.name ?? labels.projects,
        location,
        dropTarget: { kind: 'project-root', projectId: location.projectId },
      },
    ]
  }

  // User folder: walk up parentId chain to collect ancestor folders.
  const byId = new Map(tree.folders.map((f) => [f.id, f]))
  const chain: AssetFolderSummary[] = []
  let cur: string | null = location.folderId
  const seen = new Set<string>()
  while (cur) {
    if (seen.has(cur)) break
    seen.add(cur)
    const row = byId.get(cur)
    if (!row) break
    chain.unshift(row)
    cur = row.parentId
  }

  const segs: BreadcrumbSegment[] = [rootSeg]
  const topProjectId = chain[0]?.projectId ?? null
  if (topProjectId) {
    const project = tree.projects.find((p) => p.projectId === topProjectId)
    segs.push({ key: 'projects-root', label: labels.projects, location: { kind: 'projects-root' } })
    segs.push({
      key: `project-${topProjectId}`,
      label: project?.name ?? labels.projects,
      location: { kind: 'project-root', projectId: topProjectId },
      dropTarget: { kind: 'project-root', projectId: topProjectId },
    })
  }
  for (const folder of chain) {
    segs.push({
      key: `folder-${folder.id}`,
      label: folder.name,
      location: { kind: 'folder', folderId: folder.id },
      dropTarget: { kind: 'folder', folderId: folder.id },
    })
  }
  return segs
}

/** Upload owner fields for uploading while viewing `location`. */
export function uploadOwnerForLocation(
  tree: AssetFolderTree,
  location: AssetLocation,
  context?: Pick<AssetContext, 'projectId' | 'designId' | 'boardId'>,
): AssetUploadOwner {
  if (location.kind === 'project-root') return { projectId: location.projectId }
  if (location.kind === 'folder') {
    const folder = tree.folders.find((f) => f.id === location.folderId)
    return {
      ...(folder?.projectId ? { projectId: folder.projectId } : {}),
      folderId: location.folderId,
    }
  }
  if (location.kind === 'drafts' && !context?.projectId) {
    if (context?.designId) return { designId: context.designId }
    if (context?.boardId) return { boardId: context.boardId }
  }
  return {}
}

/** Whether uploading directly is supported at `location`. */
export function canUploadAt(
  location: AssetLocation,
  context?: Pick<AssetContext, 'projectId' | 'designId' | 'boardId'>,
): boolean {
  if (location.kind === 'drafts') return Boolean(!context?.projectId && (context?.designId || context?.boardId))
  return location.kind !== 'projects-root' && location.kind !== 'ai'
}

/** Builds the Next.js asset list BFF URL for `location` (or global search across all folders when `query` is non-empty). */
export function assetsUrlForLocation(
  workspaceId: string,
  brandId: string,
  tree: AssetFolderTree,
  location: AssetLocation,
  query = '',
): string | null {
  const q = query.trim()
  const params = new URLSearchParams()
  if (q) {
    params.set('scope', 'all')
    params.set('q', q)
    return `${brandPath(workspaceId, brandId, 'assets', 'data')}?${params.toString()}`
  }

  if (location.kind === 'projects-root') return null
  if (location.kind === 'brand-root') {
    params.set('scope', 'brand')
    params.set('folderId', 'root')
  } else if (location.kind === 'project-root') {
    params.set('scope', 'project')
    params.set('projectId', location.projectId)
    params.set('folderId', 'root')
  } else if (location.kind === 'folder') {
    const folder = tree.folders.find((f) => f.id === location.folderId)
    if (folder?.projectId) {
      params.set('scope', 'project')
      params.set('projectId', folder.projectId)
    } else {
      params.set('scope', 'brand')
    }
    params.set('folderId', location.folderId)
  } else if (location.kind === 'ai') {
    params.set('scope', 'all')
    params.set('madeWithAi', '1')
  } else if (location.kind === 'drafts') {
    params.set('scope', 'drafts')
  }
  return `${brandPath(workspaceId, brandId, 'assets', 'data')}?${params.toString()}`
}

/** Human-readable folder path label for an asset (used on global search hits). */
export function assetPathLabel(
  tree: AssetFolderTree,
  asset: Pick<AssetSummary, 'projectId' | 'designId' | 'boardId' | 'folderId'>,
  labels: { root: string; projects: string; drafts: string },
): string {
  if (asset.folderId) {
    const byId = new Map(tree.folders.map((f) => [f.id, f]))
    const names: string[] = []
    let cur: string | null = asset.folderId
    const seen = new Set<string>()
    while (cur) {
      if (seen.has(cur)) break
      seen.add(cur)
      const row = byId.get(cur)
      if (!row) break
      names.unshift(row.name)
      cur = row.parentId
    }
    if (asset.projectId) {
      const proj = tree.projects.find((p) => p.projectId === asset.projectId)
      if (proj) names.unshift(proj.name)
    }
    if (names.length > 0) return names.join(' / ')
  }
  if (asset.projectId) {
    const proj = tree.projects.find((p) => p.projectId === asset.projectId)
    return proj ? `${labels.projects} / ${proj.name}` : labels.projects
  }
  if (asset.designId || asset.boardId) return labels.drafts
  return labels.root
}

/** Human-readable parent location label for a folder (used on global search hits). */
export function folderParentPathLabel(
  tree: AssetFolderTree,
  folder: Pick<AssetFolderSummary, 'projectId' | 'parentId'>,
  labels: { root: string; projects: string },
): string {
  const names: string[] = []
  if (folder.parentId) {
    const byId = new Map(tree.folders.map((f) => [f.id, f]))
    let cur: string | null = folder.parentId
    const seen = new Set<string>()
    while (cur) {
      if (seen.has(cur)) break
      seen.add(cur)
      const row = byId.get(cur)
      if (!row) break
      names.unshift(row.name)
      cur = row.parentId
    }
  }
  if (folder.projectId) {
    const proj = tree.projects.find((p) => p.projectId === folder.projectId)
    names.unshift(proj ? proj.name : labels.projects)
  }
  if (names.length > 0) return names.join(' / ')
  return labels.root
}

/** Flattened indented list of every valid destination for "Move to…" pickers and folder dropdowns. */
export function flattenedFolderTargets(
  tree: AssetFolderTree,
  labels: { root: string },
  options?: { excludeFolderId?: string | undefined },
): FlattenedFolderTarget[] {
  const out: FlattenedFolderTarget[] = [{ key: 'brand-root', label: labels.root, depth: 0, target: { kind: 'brand-root' } }]
  const excluded = options?.excludeFolderId
  const excludedSet = excluded ? new Set([excluded, ...descendantsOfFolder(tree, excluded)]) : null

  const pushChildren = (projectId: string | null, parentId: string | null, depth: number) => {
    const children = tree.folders.filter((f) => f.projectId === projectId && f.parentId === parentId)
    for (const folder of children) {
      if (excludedSet?.has(folder.id)) continue
      out.push({
        key: `folder-${folder.id}`,
        label: folder.name,
        depth,
        target: { kind: 'folder', folderId: folder.id },
      })
      pushChildren(projectId, folder.id, depth + 1)
    }
  }

  pushChildren(null, null, 1)

  for (const project of visibleProjectFolders(tree)) {
    out.push({
      key: `project-${project.projectId}`,
      label: project.name,
      depth: 0,
      target: { kind: 'project-root', projectId: project.projectId },
      isProject: true,
    })
    pushChildren(project.projectId, null, 1)
  }

  return out
}

/** Builds the PATCH `/assets/:id` body cleanly without undefined keys. */
export function moveAssetBody(target: FolderDropTarget): { projectId?: string | null; folderId: string | null } {
  if (target.kind === 'brand-root') return { projectId: null, folderId: null }
  if (target.kind === 'project-root') return { projectId: target.projectId, folderId: null }
  return { folderId: target.folderId }
}

/** Builds the PATCH `/assets/folders/:id` body to move a folder to `target`. */
export function moveFolderBody(target: FolderDropTarget): { projectId?: string | null; parentId: string | null } {
  if (target.kind === 'brand-root') return { projectId: null, parentId: null }
  if (target.kind === 'project-root') return { projectId: target.projectId, parentId: null }
  return { parentId: target.folderId }
}
