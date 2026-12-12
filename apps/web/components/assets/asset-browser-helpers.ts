// Hooks and helpers extracted from AssetBrowser: folder-card builder, empty-state copy, and data/upload loading.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  type AssetFolderSummary,
  type AssetFolderTree,
  AssetSummary,
  isMediaAsset,
  isVectorAsset,
  type ProjectAssetFolderSummary,
} from '@dazbee/schema'

import type { AssetUploadItem } from '@/components/editor/flyouts/asset-upload-box.tsx'
import type { AssetCategory } from '@/lib/editor/asset-filter.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format, type Messages } from '@/lib/i18n/index.ts'
import { sendAsset } from '@/lib/upload-asset.ts'

import type { AssetContext } from './asset-context.ts'
import { fetchFolderTree } from './asset-folder-api.ts'
import { type FolderCardItem, useFolderMeta } from './asset-folder-cards.tsx'
import {
  type AssetLocation,
  assetsUrlForLocation,
  canUploadAt,
  EMPTY_FOLDER_TREE,
  folderParentPathLabel,
  uploadOwnerForLocation,
} from './asset-folders-model.ts'

const SEARCH_DELAY_MS = 150

/** Manages brand folder tree loading, scoped asset fetching, and parallel file uploads. */
export function useAssetBrowserData({
  workspaceId,
  brandId,
  context,
  source,
  location,
  query,
  changed,
  mode,
  rasterOnly,
  onPick,
}: {
  workspaceId: string
  brandId: string
  context: AssetContext
  source: 'assets' | 'graphics' | 'stock'
  location: AssetLocation
  query: string
  changed: number
  mode: 'page' | 'panel' | 'picker'
  rasterOnly: boolean
  onPick?: ((asset: AssetSummary, detail: number, pointerType: string) => void) | undefined
}) {
  const [tree, setTree] = useState<AssetFolderTree>(EMPTY_FOLDER_TREE)
  const [treeLoaded, setTreeLoaded] = useState(false)
  const [treeFailed, setTreeFailed] = useState(false)
  const [fetched, setFetched] = useState<AssetSummary[] | null>(null)
  const [assetLoadFailed, setAssetLoadFailed] = useState(false)
  const [uploads, setUploads] = useState<AssetUploadItem[]>([])
  const [version, setVersion] = useState(0)
  const prevQueryRef = useRef(query)
  const prevUrlRef = useRef<string | null>(null)

  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  const activeOwner = useMemo(() => uploadOwnerForLocation(tree, location, context), [tree, location, context])
  const listUrl = useMemo(
    () => assetsUrlForLocation(workspaceId, brandId, tree, location, query, treeLoaded),
    [workspaceId, brandId, tree, location, query, treeLoaded],
  )

  useEffect(() => {
    setTreeLoaded(false)
    setTreeFailed(false)
  }, [workspaceId, brandId])

  useEffect(() => {
    if (source !== 'assets') return
    let live = true
    setTreeFailed(false)
    fetchFolderTree(workspaceId, brandId)
      .then((next) => {
        if (!live) return
        setTree(next)
        setTreeLoaded(true)
        setTreeFailed(false)
      })
      .catch(() => {
        if (live) setTreeFailed(true)
      })
    return () => {
      live = false
    }
  }, [workspaceId, brandId, version, changed, source])

  useEffect(() => {
    if (source !== 'assets') return
    const queryChanged = query !== prevQueryRef.current
    const urlChanged = listUrl !== prevUrlRef.current
    prevQueryRef.current = query
    prevUrlRef.current = listUrl

    if (!listUrl) {
      // Wait for folder tree on deep-linked folders; projects-root has no direct assets.
      setFetched(location.kind === 'projects-root' ? [] : null)
      setAssetLoadFailed(false)
      return
    }

    const ask = new AbortController()
    setAssetLoadFailed(false)
    if (urlChanged && !queryChanged) setFetched(null)
    const delay = queryChanged && query.trim().length > 0 ? SEARCH_DELAY_MS : 0
    const timer = setTimeout(() => {
      fetch(listUrl, { signal: ask.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const list = AssetSummary.array().parse(await response.json())
          if (ask.signal.aborted) return
          setAssetLoadFailed(false)
          setFetched(rasterOnly ? list.filter((a) => !isVectorAsset(a) && !isMediaAsset(a)) : list)
        })
        .catch(() => {
          if (!ask.signal.aborted) {
            setFetched(null)
            setAssetLoadFailed(true)
          }
        })
    }, delay)
    return () => {
      clearTimeout(timer)
      ask.abort()
    }
  }, [listUrl, location.kind, query, version, changed, source, rasterOnly])

  const loadFailed =
    assetLoadFailed ||
    (treeFailed && (location.kind === 'projects-root' || (!treeLoaded && location.kind === 'folder')))

  const upload = useCallback(
    (files: File[]) => {
      if (!canUploadAt(location, context)) return
      for (const file of files) {
        const key = `${file.name}-${file.size}-${Math.random()}`
        const change = (patch: Partial<AssetUploadItem>) =>
          setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...patch } : u)))
        setUploads((all) => [...all, { key, name: file.name, progress: 0 }])
        sendAsset(workspaceId, brandId, file, (progress) => change({ progress }), activeOwner)
          .then((asset) => {
            setUploads((all) => all.filter((u) => u.key !== key))
            refresh()
            if (mode === 'picker' && (!rasterOnly || (!isVectorAsset(asset) && !isMediaAsset(asset)))) {
              onPick?.(asset, 1, 'mouse')
            }
          })
          .catch((error: unknown) => change({ error: error instanceof Error ? error.message : String(error) }))
      }
    },
    [workspaceId, brandId, context, activeOwner, location, refresh, mode, rasterOnly, onPick],
  )

  const replaceAsset = useCallback(
    (updated: AssetSummary) => setFetched((all) => all?.map((a) => (a.id === updated.id ? updated : a)) ?? null),
    [],
  )
  const removeFromList = useCallback((id: string) => setFetched((all) => all?.filter((a) => a.id !== id) ?? null), [])
  const dismissUpload = useCallback((key: string) => setUploads((all) => all.filter((x) => x.key !== key)), [])

  return {
    tree,
    activeOwner,
    fetched,
    loadFailed,
    uploads,
    refresh,
    upload,
    replaceAsset,
    removeFromList,
    dismissUpload,
  }
}

export function useFolderCards({
  searched,
  tree,
  activeProjects,
  location,
  directSubfolders,
  navigate,
}: {
  searched: string
  tree: AssetFolderTree
  activeProjects: readonly ProjectAssetFolderSummary[]
  location: AssetLocation
  directSubfolders: readonly AssetFolderSummary[]
  navigate: (loc: AssetLocation) => void
}): FolderCardItem[] {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  const locale = useLocale()
  const folderMeta = useFolderMeta()

  return useMemo(() => {
    const q = searched.toLowerCase()
    if (q) {
      const pathLabels = { root: f.brandRoot, projects: f.projectsAuto }
      const matchedUsers: FolderCardItem[] = tree.folders
        .filter((folder) => folder.name.toLowerCase().includes(q))
        .map((folder) => {
          const parentPath = folderParentPathLabel(tree, folder, pathLabels)
          const counts = folderMeta(folder.subfolderCount, folder.assetCount)
          return {
            key: `folder-${folder.id}`,
            kind: 'user',
            name: folder.name,
            meta: format(f.searchFolderMeta, { path: parentPath, meta: counts }),
            folder,
            dropTarget: { kind: 'folder', folderId: folder.id },
            onOpen: () => navigate({ kind: 'folder', folderId: folder.id }),
          }
        })
      const matchedProjects: FolderCardItem[] = activeProjects
        .filter((p) => p.name.toLowerCase().includes(q))
        .map((p) => ({
          key: `project-${p.projectId}`,
          kind: 'project',
          name: p.name,
          meta: format(f.searchFolderMeta, {
            path: f.projectsAuto,
            meta: folderMeta(p.subfolderCount, p.assetCount),
          }),
          badge: p.archived ? f.archivedBadge : f.autoBadge,
          dropTarget: { kind: 'project-root', projectId: p.projectId },
          onOpen: () => navigate({ kind: 'project-root', projectId: p.projectId }),
        }))
      return [...matchedUsers, ...matchedProjects]
    }

    if (location.kind === 'projects-root') {
      return activeProjects.map((p) => ({
        key: `project-${p.projectId}`,
        kind: 'project',
        name: p.name,
        meta: folderMeta(p.subfolderCount, p.assetCount),
        badge: p.archived ? f.archivedBadge : undefined,
        dropTarget: { kind: 'project-root', projectId: p.projectId },
        onOpen: () => navigate({ kind: 'project-root', projectId: p.projectId }),
      }))
    }

    const cards: FolderCardItem[] = []
    if (location.kind === 'brand-root') {
      if (activeProjects.length > 0) {
        cards.push({
          key: 'auto-projects',
          kind: 'projects-root',
          name: f.projectsAuto,
          meta: counted(locale, f.projectCount, activeProjects.length),
          badge: f.autoBadge,
          onOpen: () => navigate({ kind: 'projects-root' }),
        })
      }
      if (tree.aiCount > 0) {
        cards.push({
          key: 'auto-ai',
          kind: 'ai',
          name: t.madeWithAi,
          meta: counted(locale, f.fileCount, tree.aiCount),
          badge: f.autoBadge,
          onOpen: () => navigate({ kind: 'ai' }),
        })
      }
      if (tree.draftCount > 0) {
        cards.push({
          key: 'auto-drafts',
          kind: 'drafts',
          name: f.draftsAuto,
          meta: counted(locale, f.fileCount, tree.draftCount),
          badge: f.autoBadge,
          onOpen: () => navigate({ kind: 'drafts' }),
        })
      }
    }

    for (const folder of directSubfolders) {
      cards.push({
        key: `folder-${folder.id}`,
        kind: 'user',
        name: folder.name,
        meta: folderMeta(folder.subfolderCount, folder.assetCount),
        folder,
        dropTarget: { kind: 'folder', folderId: folder.id },
        onOpen: () => navigate({ kind: 'folder', folderId: folder.id }),
      })
    }
    return cards
  }, [searched, tree, activeProjects, location, directSubfolders, folderMeta, f, t.madeWithAi, locale, navigate])
}

export function emptyCopyFor(
  t: Messages['editor']['assetLibrary'],
  category: AssetCategory,
  location: AssetLocation,
): { title: string; line: string; art: 'media' | 'cards' | 'folder' } {
  const f = t.folders
  if (category === 'vectors') return { title: t.emptyVectors.title, line: t.emptyVectors.line, art: 'cards' }
  if (category === 'videos') return { title: t.emptyVideos.title, line: t.emptyVideos.line, art: 'media' }
  if (category === 'audio') return { title: t.emptyAudio.title, line: t.emptyAudio.line, art: 'media' }
  if (category === 'images') return { title: t.noPhotosInCategory.title, line: t.noPhotosInCategory.line, art: 'cards' }
  if (location.kind === 'projects-root')
    return { title: f.projectsEmptyTitle, line: f.projectsEmptyLine, art: 'folder' }
  if (location.kind === 'ai') return { title: f.aiEmptyTitle, line: f.aiEmptyLine, art: 'media' }
  if (location.kind === 'drafts') return { title: f.draftsEmptyTitle, line: f.draftsEmptyLine, art: 'media' }
  if (location.kind === 'folder') return { title: f.folderEmptyTitle, line: f.folderEmptyLine, art: 'folder' }
  if (location.kind === 'project-root') return { title: t.emptyProjectTitle, line: t.emptyProjectLine, art: 'media' }
  return { title: t.empty.title, line: t.empty.line, art: 'media' }
}
