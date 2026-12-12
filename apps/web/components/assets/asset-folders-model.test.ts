import { describe, expect, it } from 'vitest'

import type { AssetFolderTree } from '@dazbee/schema'

import {
  assetPathLabel,
  assetsUrlForLocation,
  breadcrumbsOf,
  canCreateSubfolder,
  canMoveFolderTo,
  canUploadAt,
  defaultLocationFor,
  flattenedFolderTargets,
  folderParentPathLabel,
  locationFromSearchParams,
  locationToQueryString,
  subfoldersOf,
  uploadOwnerForLocation,
} from './asset-folders-model.ts'

const NOW = '2026-12-11T10:00:00.000Z'
const LABELS = { root: 'Assets', projects: 'Projects', ai: 'Made with AI', drafts: 'Drafts' }

const folder = (id: string, name: string, parentId: string | null = null, projectId: string | null = null) => ({
  id,
  brandId: 'b1',
  projectId,
  parentId,
  name,
  assetCount: 1,
  subfolderCount: 0,
  previewAssetIds: [],
  createdAt: NOW,
  updatedAt: NOW,
})

const TREE: AssetFolderTree = {
  folders: [
    folder('f1', 'Product shots', null, null),
    folder('f2', 'Packaging', 'f1', null),
    folder('f3', 'Bottle', 'f2', null),
    folder('f4', 'Label', 'f3', null),
    folder('pf1', 'Hero', null, 'p1'),
  ],
  projects: [
    { projectId: 'p1', name: 'Summer launch', archived: false, assetCount: 3, subfolderCount: 1, previewAssetIds: [] },
    { projectId: 'p2', name: 'Old empty', archived: true, assetCount: 0, subfolderCount: 0, previewAssetIds: [] },
  ],
  aiCount: 2,
  aiPreviewAssetIds: [],
  draftCount: 1,
  draftPreviewAssetIds: [],
}

describe('asset-folders-model', () => {
  it('round-trips URL search params and builds breadcrumbs for Brand and Project nested folders', () => {
    const loc = { kind: 'folder' as const, folderId: 'pf1' }
    const qs = locationToQueryString(loc, TREE)
    expect(qs).toBe('?project=p1&folder=pf1')
    expect(locationFromSearchParams(new URLSearchParams(qs))).toEqual(loc)

    expect(breadcrumbsOf(TREE, { kind: 'folder', folderId: 'f2' }, LABELS).map((b) => b.label)).toEqual([
      'Assets',
      'Product shots',
      'Packaging',
    ])
    expect(breadcrumbsOf(TREE, { kind: 'folder', folderId: 'pf1' }, LABELS).map((b) => b.label)).toEqual([
      'Assets',
      'Projects',
      'Summer launch',
      'Hero',
    ])
    expect(breadcrumbsOf(TREE, { kind: 'drafts' }, LABELS).map((b) => b.label)).toEqual(['Assets', 'Drafts'])

    expect(defaultLocationFor({ workspaceId: 'w1', brandId: 'b1', projectId: 'p1', designId: 'd1' })).toEqual({
      kind: 'project-root',
      projectId: 'p1',
    })
    expect(defaultLocationFor({ workspaceId: 'w1', brandId: 'b1', designId: 'd1' })).toEqual({ kind: 'drafts' })
    expect(defaultLocationFor({ workspaceId: 'w1', brandId: 'b1', boardId: 'bd1' })).toEqual({ kind: 'drafts' })
    expect(defaultLocationFor({ workspaceId: 'w1', brandId: 'b1' })).toEqual({ kind: 'brand-root' })

    expect(canUploadAt({ kind: 'drafts' }, { designId: 'd1' })).toBe(true)
    expect(canUploadAt({ kind: 'drafts' })).toBe(false)
    expect(uploadOwnerForLocation(TREE, { kind: 'drafts' }, { designId: 'd1' })).toEqual({ designId: 'd1' })
  })

  it('enforces max depth 4 on subfolder creation and blocks cycles or over-deep folder moves', () => {
    expect(canCreateSubfolder(TREE, { kind: 'brand-root' })).toBe(true)
    expect(canCreateSubfolder(TREE, { kind: 'folder', folderId: 'f3' })).toBe(true)
    expect(canCreateSubfolder(TREE, { kind: 'folder', folderId: 'f4' })).toBe(false)
    expect(canCreateSubfolder(TREE, { kind: 'ai' })).toBe(false)

    // Cannot move f1 into itself or its descendant f2
    expect(canMoveFolderTo(TREE, 'f1', { kind: 'folder', folderId: 'f1' })).toBe(false)
    expect(canMoveFolderTo(TREE, 'f1', { kind: 'folder', folderId: 'f2' })).toBe(false)
    // f1 has subtree height 4, so moving f1 under pf1 (depth 1) would be depth 5 -> refused
    expect(canMoveFolderTo(TREE, 'f1', { kind: 'folder', folderId: 'pf1' })).toBe(false)
    // Moving leaf f4 under pf1 (depth 1 -> total depth 2) is allowed
    expect(canMoveFolderTo(TREE, 'f4', { kind: 'folder', folderId: 'pf1' })).toBe(true)
    // Moving f1 to brand-root is a no-op
    expect(canMoveFolderTo(TREE, 'f1', { kind: 'brand-root' })).toBe(false)
    // Moving pf1 to brand-root is valid
    expect(canMoveFolderTo(TREE, 'pf1', { kind: 'brand-root' })).toBe(true)
  })

  it('builds filesystem list URLs, global search URLs, upload owners, subfolders, and flattened targets', () => {
    expect(subfoldersOf(TREE, { kind: 'brand-root' }).map((f) => f.id)).toEqual(['f1'])
    expect(subfoldersOf(TREE, { kind: 'project-root', projectId: 'p1' }).map((f) => f.id)).toEqual(['pf1'])

    expect(assetsUrlForLocation('w1', 'b1', TREE, { kind: 'brand-root' })).toBe(
      '/w/w1/brands/b1/assets/data?scope=brand&folderId=root',
    )
    expect(assetsUrlForLocation('w1', 'b1', TREE, { kind: 'folder', folderId: 'pf1' })).toBe(
      '/w/w1/brands/b1/assets/data?scope=project&projectId=p1&folderId=pf1',
    )
    expect(assetsUrlForLocation('w1', 'b1', TREE, { kind: 'folder', folderId: 'pf1' }, '', false)).toBeNull()
    expect(assetsUrlForLocation('w1', 'b1', TREE, { kind: 'folder', folderId: 'pf1' }, 'bottle')).toBe(
      '/w/w1/brands/b1/assets/data?scope=all&q=bottle',
    )
    expect(assetsUrlForLocation('w1', 'b1', TREE, { kind: 'projects-root' })).toBeNull()

    expect(uploadOwnerForLocation(TREE, { kind: 'folder', folderId: 'pf1' })).toEqual({
      projectId: 'p1',
      folderId: 'pf1',
    })
    expect(assetPathLabel(TREE, { projectId: 'p1', designId: null, boardId: null, folderId: 'pf1' }, LABELS)).toBe(
      'Summer launch / Hero',
    )
    expect(folderParentPathLabel(TREE, { projectId: null, parentId: null }, LABELS)).toBe('Assets')
    expect(folderParentPathLabel(TREE, { projectId: null, parentId: 'f1' }, LABELS)).toBe('Product shots')
    expect(folderParentPathLabel(TREE, { projectId: null, parentId: 'f2' }, LABELS)).toBe('Product shots / Packaging')
    expect(folderParentPathLabel(TREE, { projectId: 'p1', parentId: null }, LABELS)).toBe('Summer launch')
    expect(folderParentPathLabel(TREE, { projectId: 'p1', parentId: 'pf1' }, LABELS)).toBe('Summer launch / Hero')

    const targets = flattenedFolderTargets(TREE, { root: 'Assets' }, { excludeFolderId: 'f2' })
    expect(targets.map((t) => `${t.depth}:${t.label}`)).toEqual([
      '0:Assets',
      '1:Product shots',
      '0:Summer launch',
      '1:Hero',
    ])
  })
})
