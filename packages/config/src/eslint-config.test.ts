import { fileURLToPath } from 'node:url'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  overrideConfigFile: fileURLToPath(new URL('../eslint.config.js', import.meta.url)),
})

async function ruleIds(code: string, filePath = 'src/sample.ts') {
  const [result] = await eslint.lintText(code, { filePath })
  return result?.messages.map((m) => m.ruleId) ?? []
}

const linesOfCode = (count: number) =>
  Array.from({ length: count }, (_, i) => `export const v${i} = ${i}`).join('\n') + '\n'

describe('preset', () => {
  beforeAll(async () => {
    await ruleIds('')
  })

  it('enforces no-use-before-define on constants, classes, types and JS, while allowing hoisted functions and mutual types', async () => {
    const bad = [
      'export const a = b',
      'const b = 1',
      'export const c = new C()',
      'class C { n = 1 }',
      'export type D = E',
      'type E = string',
      '',
    ].join('\n')
    expect(await ruleIds(bad)).toEqual([
      '@typescript-eslint/no-use-before-define',
      '@typescript-eslint/no-use-before-define',
      '@typescript-eslint/no-use-before-define',
    ])
    expect(await ruleIds('export const a = b\nconst b = 1\n', 'src/sample.js')).toEqual([
      '@typescript-eslint/no-use-before-define',
    ])
    expect(await ruleIds('export function f() { return g() }\nfunction g() { return 1 }\n')).toEqual([])
    const mutual = [
      'export type Tree = {',
      '  // eslint-disable-next-line @typescript-eslint/no-use-before-define -- the types refer to each other',
      '  leaves: Leaf[]',
      '}',
      'export type Leaf = { tree: Tree }',
      '',
    ].join('\n')
    expect(await ruleIds(mutual)).toEqual([])
  })

  it('enforces max-lines at 500 LOC ignoring comments/blanks, including test files', async () => {
    expect(await ruleIds(`// A comment.\n\n/** Block. */\n${linesOfCode(500)}`)).toEqual([])
    expect(await ruleIds(linesOfCode(501))).toEqual(['max-lines'])
    expect(await ruleIds(linesOfCode(501), 'src/sample.test.ts')).toEqual(['max-lines'])
  })
})
