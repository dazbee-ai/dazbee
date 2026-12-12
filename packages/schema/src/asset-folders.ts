// Schemas for nested user-created asset folders and auto-folder summaries (Projects, AI, Drafts).
import { z } from 'zod'

import { RecordId } from './media-types.ts'

/** Maximum nesting depth of user-created folders under Brand root or under a Project auto-folder. */
export const MAX_ASSET_FOLDER_DEPTH = 4

export const AssetFolderName = z.string().trim().min(1).max(80)
export type AssetFolderName = z.infer<typeof AssetFolderName>

export const AssetFolderSummary = z.object({
  id: RecordId,
  brandId: RecordId,
  projectId: RecordId.nullable().optional().default(null),
  parentId: RecordId.nullable().optional().default(null),
  name: z.string(),
  assetCount: z.number().int().nonnegative(),
  subfolderCount: z.number().int().nonnegative(),
  previewAssetIds: z.array(RecordId),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type AssetFolderSummary = z.infer<typeof AssetFolderSummary>

/** Virtual auto-folder representing a project's media inside the Assets filesystem. */
export const ProjectAssetFolderSummary = z.object({
  projectId: RecordId,
  name: z.string(),
  archived: z.boolean(),
  assetCount: z.number().int().nonnegative(),
  subfolderCount: z.number().int().nonnegative(),
  previewAssetIds: z.array(RecordId),
})
export type ProjectAssetFolderSummary = z.infer<typeof ProjectAssetFolderSummary>

/** Complete folder & auto-folder tree returned for a brand's Assets browser. */
export const AssetFolderTree = z.object({
  folders: z.array(AssetFolderSummary),
  projects: z.array(ProjectAssetFolderSummary),
  aiCount: z.number().int().nonnegative(),
  aiPreviewAssetIds: z.array(RecordId),
  draftCount: z.number().int().nonnegative(),
  draftPreviewAssetIds: z.array(RecordId),
})
export type AssetFolderTree = z.infer<typeof AssetFolderTree>

export const CreateAssetFolder = z.object({
  name: AssetFolderName,
  parentId: RecordId.nullable().optional(),
  projectId: RecordId.nullable().optional(),
})
export type CreateAssetFolder = z.infer<typeof CreateAssetFolder>

export const UpdateAssetFolder = z
  .object({
    name: AssetFolderName.optional(),
    parentId: RecordId.nullable().optional(),
    projectId: RecordId.nullable().optional(),
  })
  .refine(
    (u) => u.name !== undefined || u.parentId !== undefined || u.projectId !== undefined,
    'send a name, parentId, or projectId',
  )
export type UpdateAssetFolder = z.infer<typeof UpdateAssetFolder>
