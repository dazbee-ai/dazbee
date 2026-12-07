// Workspace search by name across designs, projects, and brands visible to the caller.
import { and, asc, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm'

import { brands, type Db, designs, projects } from '@dazbee/db'
import type { MemberBrands, SearchResults } from '@dazbee/schema'

const DEFAULT_LIMIT = 6

/** Escapes PostgreSQL LIKE wildcards so the query matches literally. */
function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

/**
 * Searches designs, active projects, and brands in `workspaceId` whose names contain `q`
 * (case-insensitive), restricted to `allowed` brands (null for every brand in the workspace) and
 * optionally narrowed to a single `brandId`.
 */
export async function searchWorkspace(
  db: Db,
  workspaceId: string,
  allowed: MemberBrands,
  { q, brandId, limit = DEFAULT_LIMIT }: { q: string; brandId?: string | undefined; limit?: number | undefined },
): Promise<SearchResults> {
  const scope: string[] | null = brandId ? [brandId] : allowed
  if (scope !== null && scope.length === 0) return { designs: [], projects: [], brands: [] }

  const pattern = `%${escapeLike(q)}%`
  const designBrandFilter = scope ? inArray(designs.brandId, scope) : undefined
  const projectBrandFilter = scope ? inArray(projects.brandId, scope) : undefined
  const brandIdFilter = scope ? inArray(brands.id, scope) : undefined

  const [designRows, projectRows, brandRows] = await Promise.all([
    db
      .select({
        id: designs.id,
        brandId: designs.brandId,
        brandName: brands.name,
        projectId: designs.projectId,
        projectName: projects.name,
        name: designs.name,
        updatedAt: designs.updatedAt,
      })
      .from(designs)
      .innerJoin(brands, and(eq(brands.id, designs.brandId), eq(brands.workspaceId, designs.workspaceId)))
      .leftJoin(projects, eq(projects.id, designs.projectId))
      .where(and(eq(designs.workspaceId, workspaceId), designBrandFilter, ilike(designs.name, pattern)))
      .orderBy(desc(designs.updatedAt), asc(designs.id))
      .limit(limit),

    db
      .select({
        id: projects.id,
        brandId: projects.brandId,
        brandName: brands.name,
        name: projects.name,
        updatedAt: projects.updatedAt,
        designCount: sql<number>`(
          select count(*)::int from "designs" "d"
          where "d"."workspace_id" = "projects"."workspace_id"
            and "d"."project_id" = "projects"."id"
        )`,
      })
      .from(projects)
      .innerJoin(brands, and(eq(brands.id, projects.brandId), eq(brands.workspaceId, projects.workspaceId)))
      .where(
        and(
          eq(projects.workspaceId, workspaceId),
          isNull(projects.archivedAt),
          projectBrandFilter,
          ilike(projects.name, pattern),
        ),
      )
      .orderBy(desc(projects.updatedAt), asc(projects.id))
      .limit(limit),

    db
      .select({
        id: brands.id,
        name: brands.name,
        projectCount: sql<number>`(
          select count(*)::int from "projects" "p"
          where "p"."workspace_id" = "brands"."workspace_id"
            and "p"."brand_id" = "brands"."id"
            and "p"."archived_at" is null
        )`,
        designCount: sql<number>`(
          select count(*)::int from "designs" "d"
          where "d"."workspace_id" = "brands"."workspace_id"
            and "d"."brand_id" = "brands"."id"
        )`,
      })
      .from(brands)
      .where(and(eq(brands.workspaceId, workspaceId), brandIdFilter, ilike(brands.name, pattern)))
      .orderBy(asc(brands.name), asc(brands.id))
      .limit(limit),
  ])

  return {
    designs: designRows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    projects: projectRows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    brands: brandRows,
  }
}
