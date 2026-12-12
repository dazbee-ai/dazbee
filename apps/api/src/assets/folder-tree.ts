// Pure tree calculations and summary builders for nested brand asset folders.
import type { AssetFolderSummary } from '@dazbee/schema'

export interface FolderRow {
  id: string
  brandId: string
  projectId: string | null
  parentId: string | null
  name: string
  createdAt: Date
  updatedAt: Date
}

export interface ListedAssetLight {
  id: string
  projectId: string | null
  designId: string | null
  boardId: string | null
  folderId: string | null
  tags: string[]
}

export const PREVIEW_LIMIT = 4
export const MAX_FOLDER_NAME_LENGTH = 80

export function buildChildrenMap(folders: readonly FolderRow[]): Map<string, string[]> {
  const childrenByParent = new Map<string, string[]>()
  for (const f of folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }
  return childrenByParent
}

export function depthOf(byId: ReadonlyMap<string, FolderRow>, folderId: string | null): number {
  let depth = 0
  let cur = folderId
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

export function descendantsOf(folders: readonly FolderRow[], rootId: string): string[] {
  const childrenByParent = buildChildrenMap(folders)
  const result: string[] = []
  const seen = new Set<string>([rootId])
  const stack = [...(childrenByParent.get(rootId) ?? [])]
  while (stack.length > 0) {
    const id = stack.pop()
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
    for (const child of childrenByParent.get(id) ?? []) stack.push(child)
  }
  return result
}

export function subtreeHeight(folders: readonly FolderRow[], rootId: string): number {
  const childrenByParent = buildChildrenMap(folders)
  const walk = (id: string, seen = new Set<string>()): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    const children = childrenByParent.get(id) ?? []
    if (children.length === 0) return 1
    return 1 + Math.max(...children.map((c) => walk(c, seen)))
  }
  return walk(rootId)
}

export function hasSiblingConflict(
  folders: readonly FolderRow[],
  target: { projectId: string | null; parentId: string | null; name: string },
  excludeId?: string,
): boolean {
  const lower = target.name.trim().toLowerCase()
  return folders.some(
    (f) =>
      f.id !== excludeId &&
      f.projectId === target.projectId &&
      f.parentId === target.parentId &&
      f.name.toLowerCase() === lower,
  )
}

export function disambiguateFolderName(baseName: string, takenNames: ReadonlySet<string>): string {
  if (!takenNames.has(baseName.toLowerCase())) return baseName
  let suffix = 2
  for (;;) {
    const tag = ` (${suffix})`
    const candidate = `${baseName.slice(0, MAX_FOLDER_NAME_LENGTH - tag.length).trimEnd()}${tag}`
    if (!takenNames.has(candidate.toLowerCase())) return candidate
    suffix++
  }
}

export function buildFolderSummaries(
  folders: readonly FolderRow[],
  brandAssets: readonly ListedAssetLight[],
): AssetFolderSummary[] {
  const directAssets = new Map<string, string[]>()
  const childrenByParent = buildChildrenMap(folders)

  for (const a of brandAssets) {
    if (!a.folderId) continue
    const list = directAssets.get(a.folderId) ?? []
    list.push(a.id)
    directAssets.set(a.folderId, list)
  }

  // Fallback previews from descendant folders so folders containing only subfolders still look alive.
  const previewCache = new Map<string, string[]>()
  const previewsFor = (id: string, seen = new Set<string>()): string[] => {
    const cached = previewCache.get(id)
    if (cached) return cached
    if (seen.has(id)) return []
    seen.add(id)
    const picks = [...(directAssets.get(id) ?? []).slice(0, PREVIEW_LIMIT)]
    if (picks.length < PREVIEW_LIMIT) {
      for (const childId of childrenByParent.get(id) ?? []) {
        for (const assetId of previewsFor(childId, seen)) {
          if (picks.length >= PREVIEW_LIMIT) break
          picks.push(assetId)
        }
        if (picks.length >= PREVIEW_LIMIT) break
      }
    }
    previewCache.set(id, picks)
    return picks
  }

  return folders.map((f) => ({
    id: f.id,
    brandId: f.brandId,
    projectId: f.projectId,
    parentId: f.parentId,
    name: f.name,
    assetCount: (directAssets.get(f.id) ?? []).length,
    subfolderCount: (childrenByParent.get(f.id) ?? []).length,
    previewAssetIds: previewsFor(f.id),
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  }))
}
