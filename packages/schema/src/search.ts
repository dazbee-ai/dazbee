// Read-only workspace search over designs, projects, and brands visible to the caller.
import { z } from 'zod'

import { RecordId } from './api.ts'

/** Query parameters accepted by `GET /workspaces/:workspaceId/search`. */
export const SearchQuery = z.object({
  q: z.string().trim().min(1).max(120),
  brandId: RecordId.optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
})
export type SearchQuery = z.infer<typeof SearchQuery>

export const SearchDesign = z.object({
  id: RecordId,
  brandId: RecordId,
  brandName: z.string(),
  projectId: RecordId.nullable(),
  projectName: z.string().nullable(),
  name: z.string(),
  updatedAt: z.string(),
})
export type SearchDesign = z.infer<typeof SearchDesign>

export const SearchProject = z.object({
  id: RecordId,
  brandId: RecordId,
  brandName: z.string(),
  name: z.string(),
  designCount: z.number().int().nonnegative(),
  updatedAt: z.string(),
})
export type SearchProject = z.infer<typeof SearchProject>

export const SearchBrand = z.object({
  id: RecordId,
  name: z.string(),
  projectCount: z.number().int().nonnegative(),
  designCount: z.number().int().nonnegative(),
})
export type SearchBrand = z.infer<typeof SearchBrand>

export const SearchResults = z.object({
  designs: z.array(SearchDesign),
  projects: z.array(SearchProject),
  brands: z.array(SearchBrand),
})
export type SearchResults = z.infer<typeof SearchResults>
