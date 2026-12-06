// The bundled sets' and manifests' JSON files, located from this package's directory even when a bundler
// moves the compiled module (where `import.meta.dirname` may be unset).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

let rootDir: string | undefined

/** The `@dazbee/graphics` package root containing `sets/` and `src/*.json`. */
export function graphicsRoot(): string {
  if (rootDir) return rootDir
  const candidates: string[] = []
  if (typeof import.meta.dirname === 'string') {
    candidates.push(join(import.meta.dirname, '..'))
  }
  if (typeof import.meta.url === 'string' && import.meta.url.startsWith('file:')) {
    candidates.push(join(dirname(fileURLToPath(import.meta.url)), '..'))
  }
  const cwd = process.cwd()
  candidates.push(
    resolve(cwd, 'packages', 'graphics'),
    resolve(cwd, '..', 'packages', 'graphics'),
    resolve(cwd, '..', '..', 'packages', 'graphics'),
  )
  for (const dir of candidates) {
    if (existsSync(join(dir, 'sets'))) {
      rootDir = dir
      return dir
    }
  }
  throw new Error('Could not locate @dazbee/graphics package files')
}

/** The JSON file at `path` under the package root. */
export function readPackageJson(...path: string[]): unknown {
  return JSON.parse(readFileSync(join(graphicsRoot(), ...path), 'utf8'))
}

/** The JSON file at `path` under `sets/`. */
export function readBundled(...path: string[]): unknown {
  return readPackageJson('sets', ...path)
}
