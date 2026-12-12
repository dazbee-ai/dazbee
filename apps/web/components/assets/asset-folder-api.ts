// Client fetch wrappers and drag-and-drop MIME helpers for brand asset folders and moves.
import {
  AssetFolderSummary,
  AssetFolderTree,
  AssetSummary,
  type CreateAssetFolder,
  type UpdateAssetFolder,
} from '@dazbee/schema'

import { brandPath, readJson } from '@/lib/brand-routes.ts'

import { type FolderDropTarget, moveAssetBody, moveFolderBody } from './asset-folders-model.ts'

export const ASSET_DRAG_MIME = 'application/x-dazbee-asset-id'
export const FOLDER_DRAG_MIME = 'application/x-dazbee-folder-id'

export function isInternalAssetDrag(types: readonly string[]): boolean {
  return types.includes(ASSET_DRAG_MIME) || types.includes(FOLDER_DRAG_MIME)
}

export async function fetchFolderTree(workspaceId: string, brandId: string): Promise<AssetFolderTree> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', 'folders'))
  return AssetFolderTree.parse(await readJson(response))
}

export async function createFolderRequest(
  workspaceId: string,
  brandId: string,
  input: CreateAssetFolder,
): Promise<AssetFolderSummary> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', 'folders'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  return AssetFolderSummary.parse(await readJson(response))
}

export async function updateFolderRequest(
  workspaceId: string,
  brandId: string,
  folderId: string,
  input: UpdateAssetFolder,
): Promise<AssetFolderSummary> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', 'folders', folderId), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  return AssetFolderSummary.parse(await readJson(response))
}

export async function deleteFolderRequest(workspaceId: string, brandId: string, folderId: string): Promise<void> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', 'folders', folderId), { method: 'DELETE' })
  if (response.status === 204) return
  await readJson(response)
}

export async function moveAssetToTarget(
  workspaceId: string,
  brandId: string,
  assetId: string,
  target: FolderDropTarget,
): Promise<AssetSummary> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', assetId), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(moveAssetBody(target)),
  })
  return AssetSummary.parse(await readJson(response))
}

export async function moveFolderToTarget(
  workspaceId: string,
  brandId: string,
  folderId: string,
  target: FolderDropTarget,
): Promise<AssetFolderSummary> {
  return updateFolderRequest(workspaceId, brandId, folderId, moveFolderBody(target))
}
