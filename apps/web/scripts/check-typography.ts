// Fails on hardcoded font sizes or font families in CSS and Tailwind classes, so typography stays
// on the semantic tokens in app/styles/tokens.css (`text-micro` .. `text-display`, `text-ctl-*`).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(import.meta.dirname, '..')

/** Hardcoded CSS font-size values (literal px/rem/pt/em) outside token/root declarations. */
const CSS_HARDCODED = /(?:^|[\s;{])font-size\s*:\s*[0-9.]+(?:px|rem|pt|em)\b/

/**
 * Hardcoded Tailwind typography classes:
 * - arbitrary literal font sizes (`text-[0.875rem]`, `text-[14px]`, etc.; `clamp(...)` and relative `em` allowed)
 * - raw Tailwind default size scale (`text-xs`, `text-sm`, `text-base`, `text-lg`, `text-xl`, `text-2xl`..`text-9xl`)
 * - arbitrary font families (`font-[...]`)
 */
const TW_HARDCODED =
  /(?:^|[\s"'`:])(?:text-\[[0-9.]+(?:rem|px|pt|vw|vh|ch)\]|text-(?:xs|sm|base|lg|[2-9]?xl)|font-\[[^\]]+\])(?=[\s"'`]|$)/

/** CSS files allowed to declare literal root/token font sizes. */
const ALLOWED_CSS = /(?:^|[\\/])(tokens|globals)\.css$/

export function hardcodedTypography(file: string, text: string): string[] {
  const css = file.endsWith('.css')
  if (css && ALLOWED_CSS.test(file)) return []
  return text.split('\n').flatMap((line, i) => {
    const hit = css ? CSS_HARDCODED.test(line) : TW_HARDCODED.test(line)
    return hit ? [`${file}:${i + 1}: ${line.trim()}`] : []
  })
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (name === 'node_modules' || name === '.next' || name === 'public') return []
    if (statSync(path).isDirectory()) return walk(path)
    return /\.(css|tsx?)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const problems = ['app', 'components', 'lib']
    .flatMap((d) => walk(join(root, d)))
    .flatMap((path) => hardcodedTypography(relative(root, path), readFileSync(path, 'utf8')))
  if (problems.length > 0) {
    console.error(
      `Hardcoded typography found; use semantic text tokens from app/styles/tokens.css instead:\n${problems.join('\n')}`,
    )
    process.exit(1)
  }
}
