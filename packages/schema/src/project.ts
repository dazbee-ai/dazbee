// A brand's projects (ADR-0026): campaign folders holding a brief, attachments, one Board, and
// any number of Designs.
import { z } from 'zod'

import { RecordId } from './api.ts'
import { AssetId } from './primitives.ts'

/** The longest project brief text, in characters. */
export const MAX_PROJECT_BRIEF = 8000

/** The most reference attachments a project's brief keeps. */
export const MAX_PROJECT_ATTACHMENTS = 20

/** One project of a brand as lists and the Project Hub read it. */
export const ProjectSummary = z.object({
  id: RecordId,
  brandId: RecordId,
  name: z.string(),
  brief: z.string(),
  attachmentAssetIds: z.array(AssetId),
  /** The project's single Board id, or null until the Board has been opened or prompted into. */
  boardId: RecordId.nullable(),
  /** How many editable Designs live in this project. */
  designCount: z.number().int().nonnegative(),
  /** Up to 4 preview asset ids from the project's Board for Project cards on Home. */
  previewAssetIds: z.array(AssetId).max(4).default([]),
  /** When the project was archived, or null while active. */
  archivedAt: z.iso.datetime().nullable().default(null),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type ProjectSummary = z.infer<typeof ProjectSummary>

export const CreateProject = z.object({
  name: z.string().trim().min(1).max(120),
  brief: z.string().max(MAX_PROJECT_BRIEF).default(''),
  attachmentAssetIds: z.array(AssetId).max(MAX_PROJECT_ATTACHMENTS).default([]),
})
export type CreateProject = z.infer<typeof CreateProject>

export const UpdateProject = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    brief: z.string().max(MAX_PROJECT_BRIEF).optional(),
    attachmentAssetIds: z.array(AssetId).max(MAX_PROJECT_ATTACHMENTS).optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.brief !== undefined ||
      value.attachmentAssetIds !== undefined ||
      value.archived !== undefined,
    'provide at least one field to update',
  )
export type UpdateProject = z.infer<typeof UpdateProject>
