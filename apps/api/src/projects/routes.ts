// A brand's project routes: listing, creating, updating, deleting and opening a project's single Board.
import { Hono } from 'hono'

import type { Db } from '@dazbee/db'
import { CreateProject, UpdateProject } from '@dazbee/schema'

import { ensureProjectBoard } from '../boards/boards.ts'
import { body, type Env, error, requireWriter } from '../http.ts'
import { createProject, deleteProject, findProject, listProjects, updateProject } from './projects.ts'

/** Project routes mounted under `/workspaces/:workspaceId`. */
export function projectRoutes({ db }: { db: Db }): Hono<Env> {
  const app = new Hono<Env>()

  app.get('/brands/:brandId/projects', async (c) => {
    return c.json(await listProjects(db, c.var.membership.workspaceId, c.var.brand.id))
  })

  app.post('/brands/:brandId/projects', requireWriter, async (c) => {
    const input = await body(c.req.raw, CreateProject)
    if (input instanceof Response) return input
    return c.json(await createProject(db, c.var.membership.workspaceId, c.var.brand.id, input), 201)
  })

  app.get('/brands/:brandId/projects/:projectId', async (c) => {
    const project = await findProject(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('projectId'))
    return project ? c.json(project) : c.json(error('No such project'), 404)
  })

  app.patch('/brands/:brandId/projects/:projectId', requireWriter, async (c) => {
    const input = await body(c.req.raw, UpdateProject)
    if (input instanceof Response) return input
    const project = await updateProject(
      db,
      c.var.membership.workspaceId,
      c.var.brand.id,
      c.req.param('projectId'),
      input,
    )
    return project ? c.json(project) : c.json(error('No such project'), 404)
  })

  app.delete('/brands/:brandId/projects/:projectId', requireWriter, async (c) => {
    const deleted = await deleteProject(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('projectId'))
    return deleted ? c.body(null, 204) : c.json(error('No such project'), 404)
  })

  // Gets the project's single Board, creating it on first open (ADR-0026).
  app.get('/brands/:brandId/projects/:projectId/board', async (c) => {
    const { workspaceId } = c.var.membership
    const board = await ensureProjectBoard(db, workspaceId, c.var.brand.id, c.req.param('projectId'))
    return board
      ? c.json({ ...board, member: { userId: c.var.session.userId, workspaceId } })
      : c.json(error('No such project'), 404)
  })

  return app
}
