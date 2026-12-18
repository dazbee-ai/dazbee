// The check CI runs (`drizzle-kit generate` on a copy of a migrations folder against `tables.ts`) plus `newId`.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { newId } from './ids.ts'
import { MIGRATIONS } from './index.ts'
import { checkMigrations } from './migrations-check.ts'

async function withTempFolder<T>(fn: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'dazbee-migrations-test-'))
  try {
    return await fn(folder)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function withCopiedMigrations<T>(fn: (folder: string) => Promise<T>): Promise<T> {
  return withTempFolder(async (folder) => {
    await cp(MIGRATIONS, folder, { recursive: true })
    return fn(folder)
  })
}

describe('newId', () => {
  it('makes unique 12-character lowercase alphanumeric ids', () => {
    const ids = new Set(Array.from({ length: 2_000 }, () => newId()))
    expect(ids.size).toBe(2_000)
    for (const id of ids) expect(id).toMatch(/^[0-9a-z]{12}$/)
  })
})

describe('checkMigrations', () => {
  it.concurrent('passes the migrations kept with tables.ts', async () => {
    expect(await checkMigrations(MIGRATIONS)).toEqual({ ok: true })
  })

  it.concurrent('fails a folder that lacks a migration tables.ts needs, leaving the folder untouched', async () => {
    await withTempFolder(async (folder) => {
      const check = await checkMigrations(folder)
      expect(check).toMatchObject({ ok: false, reason: 'drizzle-kit generate wrote a migration' })
      expect(await readdir(folder)).toEqual([])
    })
  })

  it.concurrent('fails when drizzle-kit would ask whether a column was renamed', async () => {
    await withCopiedMigrations(async (folder) => {
      const snapshots = (await readdir(join(folder, 'meta')))
        .filter((file) => file.endsWith('_snapshot.json'))
        .toSorted()
      const newest = join(folder, 'meta', snapshots.at(-1) ?? '')
      const snapshot = JSON.parse(await readFile(newest, 'utf8')) as {
        tables: Record<string, { columns: Record<string, { name: string }> }>
      }
      const columns = snapshot.tables['public.workspaces']?.columns ?? {}
      const { name, ...rest } = columns
      if (!name) throw new Error('the snapshot has no workspaces.name')
      snapshot.tables['public.workspaces'] = {
        ...snapshot.tables['public.workspaces'],
        columns: { ...rest, title: { ...name, name: 'title' } },
      }
      await writeFile(newest, JSON.stringify(snapshot))
      const check = await checkMigrations(folder)
      expect(check).toMatchObject({ ok: false, reason: 'drizzle-kit generate asked a question or failed' })
    })
  })

  it.concurrent('fails on unlisted SQL/snapshot files or when past its time limit', async () => {
    const reason = 'the journal, the SQL files and the snapshots list different migrations'
    await withCopiedMigrations(async (withSql) => {
      await writeFile(join(withSql, '9999_unlisted.sql'), 'select 1;')
      expect(await checkMigrations(withSql)).toMatchObject({ ok: false, reason })
    })
    await withCopiedMigrations(async (withSnapshot) => {
      await cp(join(withSnapshot, 'meta', '0000_snapshot.json'), join(withSnapshot, 'meta', '9999_snapshot.json'))
      expect(await checkMigrations(withSnapshot)).toMatchObject({ ok: false, reason })
    })
    expect(await checkMigrations(MIGRATIONS, 1)).toMatchObject({
      ok: false,
      reason: 'drizzle-kit generate ran past 0.001 s',
    })
  })
})
