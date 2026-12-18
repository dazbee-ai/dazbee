import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Linter } from 'eslint'
import { afterEach, describe, expect, it } from 'vitest'

import { adr0001Pattern, webAliasPatterns } from '../eslint.config.js'
import { checkRepo, findViolations, type WorkspacePackage } from './dependency-direction.ts'
import { findImportRuleGaps } from './import-rules.ts'
import { yjsPackagesIn } from './no-yjs.ts'

const workspacePackage = (name: string, dir: string, deps: string[] = []): WorkspacePackage => ({ name, dir, deps })
const importRule = (...patterns: object[]): Linter.Config => ({
  rules: { 'no-restricted-imports': ['error', { patterns }] },
})
const preset = importRule(adr0001Pattern)

const lockfile = (...packages: string[]) =>
  [
    "lockfileVersion: '9.0'",
    'importers:',
    '  packages/doc:',
    '    dependencies:',
    ...packages.flatMap((name) => [`      ${name}:`, '        specifier: ^1.0.0', '        version: 1.0.0']),
    'packages:',
    ...packages.map((name) => (name.startsWith('@') ? `  '${name}@1.0.0':` : `  ${name}@1.0.0:`)),
    'snapshots:',
    ...packages.map((name) => (name.startsWith('@') ? `  '${name}@1.0.0':` : `  ${name}@1.0.0:`)),
    '    dependencies:',
    ...packages.map((name) => `      ${name.startsWith('@') ? `'${name}'` : name}: 1.0.0`),
  ].join('\n')

describe('checkRepo', () => {
  let root: string
  const repo = (workspaceYaml: string) => {
    root = mkdtempSync(join(tmpdir(), 'dazbee-deps-'))
    writeFileSync(join(root, 'pnpm-workspace.yaml'), workspaceYaml)
  }
  const pkg = (dir: string, json: object) => {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, 'package.json'), JSON.stringify(json))
  }
  const eslintConfig = (dir: string, config: Linter.Config[]) => {
    writeFileSync(join(root, dir, 'eslint.config.js'), `export default ${JSON.stringify(config)}\n`)
  }
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('reads workspaces, checks dependency fields, and rejects bad workspace configs', async () => {
    repo('packages:\n  - apps/*\n  - packages/*\n')
    pkg('apps/web', { name: '@dazbee/web' })
    pkg('packages/doc', { name: '@dazbee/doc', devDependencies: { '@dazbee/web': 'workspace:*' } })
    expect(await checkRepo(root)).toEqual(['@dazbee/doc (a package) depends on @dazbee/web (an app)'])

    rmSync(root, { recursive: true, force: true })
    repo('packages:\n  - apps/*\n  - packages/**\n')
    pkg('apps/web', { name: '@dazbee/web' })
    expect(await checkRepo(root)).toEqual(['pnpm-workspace.yaml: cannot check the pattern "packages/**"; use "dir/*"'])

    rmSync(root, { recursive: true, force: true })
    repo('packages:\n  - apps/*\n')
    expect(await checkRepo(root)).toEqual(['pnpm-workspace.yaml: no workspace packages found'])
  })

  it('flags ESLint configs missing adr0001Pattern or webAliasPatterns', async () => {
    repo('packages:\n  - packages/*\n  - apps/*\n')
    pkg('packages/doc', { name: '@dazbee/doc', type: 'module' })
    eslintConfig('packages/doc', [
      importRule(adr0001Pattern),
      { files: ['src/**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: ['yjs'] }] } },
    ])
    pkg('apps/web', { name: '@dazbee/web', type: 'module' })
    eslintConfig('apps/web', [importRule(adr0001Pattern, ...webAliasPatterns), importRule(adr0001Pattern)])

    expect(await checkRepo(root)).toEqual([
      'packages/doc/eslint.config.js: block 1 (src/**/*.ts) sets no-restricted-imports without adr0001Pattern from @dazbee/config/eslint',
      'apps/web/eslint.config.js: block 1 sets no-restricted-imports without webAliasPatterns from @dazbee/config/eslint',
    ])
  })
})

describe('findViolations', () => {
  it('flags upward, cross-layer, and cyclic dependencies while allowing downward dependencies', () => {
    expect(
      findViolations([
        workspacePackage('@dazbee/web', 'apps/web'),
        workspacePackage('@dazbee/pixels', 'tests/pixels'),
        workspacePackage('@dazbee/load-test', 'tools/load'),
        workspacePackage('@dazbee/schema', 'packages/schema', ['@dazbee/web', '@dazbee/renderer']),
        workspacePackage('@dazbee/doc', 'packages/doc', ['@dazbee/pixels']),
        workspacePackage('@dazbee/db', 'packages/db', ['@dazbee/load-test']),
        workspacePackage('@dazbee/renderer', 'packages/renderer'),
      ]),
    ).toEqual([
      '@dazbee/schema (a package) depends on @dazbee/web (an app)',
      '@dazbee/schema depends on @dazbee/renderer, which comes later in schema → doc → renderer → editor',
      '@dazbee/doc (a package) depends on @dazbee/pixels (a test suite)',
      '@dazbee/db (a package) depends on @dazbee/load-test (a tool)',
    ])

    expect(
      findViolations([
        workspacePackage('@dazbee/schema', 'packages/schema', ['@dazbee/fonts']),
        workspacePackage('@dazbee/fonts', 'packages/fonts', ['@dazbee/matchers']),
        workspacePackage('@dazbee/matchers', 'packages/matchers', ['@dazbee/schema']),
      ]),
    ).toHaveLength(3)

    expect(
      findViolations([
        workspacePackage('@dazbee/schema', 'packages/schema'),
        workspacePackage('@dazbee/doc', 'packages/doc', ['@dazbee/schema']),
        workspacePackage('@dazbee/renderer', 'packages/renderer', ['@dazbee/doc', '@dazbee/schema']),
        workspacePackage('@dazbee/editor', 'packages/editor', ['@dazbee/renderer']),
        workspacePackage('@dazbee/web', 'apps/web', ['@dazbee/editor']),
      ]),
    ).toEqual([])
  })
})

describe('findImportRuleGaps', () => {
  it('passes valid blocks and rejects missing webAliasPatterns, scoped-only web rules, or warn severity', () => {
    const web = [preset, importRule(adr0001Pattern, ...webAliasPatterns)]
    expect(findImportRuleGaps('apps/web', web, new Set([preset]))).toEqual([])
    expect(findImportRuleGaps('apps/web', [preset], new Set([preset]))).toHaveLength(1)
    const scoped = { ...importRule(adr0001Pattern, ...webAliasPatterns), files: ['components/**'] }
    expect(findImportRuleGaps('apps/web', [preset, scoped], new Set([preset]))).toHaveLength(1)
    const warn: Linter.RulesRecord = { 'no-restricted-imports': ['warn', { patterns: [adr0001Pattern] }] }
    expect(findImportRuleGaps('packages/doc', [{ rules: warn }], new Set())).toEqual([
      'packages/doc/eslint.config.js: block 0 sets no-restricted-imports below error',
    ])
  })
})

describe('yjsPackagesIn', () => {
  it('flags yjs/Hocuspocus packages (direct or transitive) and ignores near-matches', () => {
    expect(yjsPackagesIn(lockfile('yjs', 'y-indexeddb', '@y/protocols', '@hocuspocus/provider', 'zod'))).toEqual([
      '@hocuspocus/provider',
      '@y/protocols',
      'y-indexeddb',
      'yjs',
    ])
    expect(
      yjsPackagesIn(
        [lockfile('zod'), '  some-editor@2.0.0:', '    dependencies:', '      y-protocols: 1.0.7'].join('\n'),
      ),
    ).toEqual(['y-protocols'])
    expect(yjsPackagesIn(lockfile('array-includes', 'yargs-parser', 'yaml', 'my-yjs', 'yjsx'))).toEqual([])
  })
})
