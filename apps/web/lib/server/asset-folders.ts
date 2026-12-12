// Server-only API calls for brand asset folders (nested user folders and auto-folder summaries).
import 'server-only'

import { z } from 'zod'

import {
  AssetFolderSummary,
  AssetFolderTree,
  type CreateAssetFolder,
  type UpdateAssetFolder,
} from '@dazbee/schema'

import { brandRoot, call, type CallOptions } from './api.ts'

export const listAssetFolders = (workspaceId: string, brandId: string, options?: CallOptions) =>
  call(AssetFolderTree, `${brandRoot(workspaceId, brandId)}/asset-folders`, undefined, options)

export const createAssetFolder = (
  workspaceId: string,
  brandId: string,
  input: CreateAssetFolder,
  options?: CallOptions,
) =>
  call(
    AssetFolderSummary,
    `${brandRoot(workspaceId, brandId)}/asset-folders`,
    { method: 'POST', body: input },
    options,
  )

export const updateAssetFolder = (
  workspaceId: string,
  brandId: string,
  folderId: string,
  input: UpdateAssetFolder,
  options?: CallOptions,
) =>
  call(
    AssetFolderSummary,
    `${brandRoot(workspaceId, brandId)}/asset-folders/${encodeURIComponent(folderId)}`,
    { method: 'PATCH', body: input },
    options,
  )

export const deleteAssetFolder = (workspaceId: string, brandId: string, folderId: string, options?: CallOptions) =>
  call(
    z.null(),
    `${brandRoot(workspaceId, brandId)}/asset-folders/${encodeURIComponent(folderId)}`,
    { method: 'DELETE' },
    options,
  )
