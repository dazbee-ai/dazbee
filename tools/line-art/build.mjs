// Run from the repository root to compare current app art with the saved originals.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, posix } from 'node:path'

const web = createRequire(resolve('apps/web/package.json'))
const ts = web('typescript')
const { createElement } = web('react')
const { renderToStaticMarkup } = web('react-dom/server')
const data = (type, bytes) => 'data:image/' + type + ';base64,' + Buffer.from(bytes).toString('base64')
const render = (component, props = {}) => renderToStaticMarkup(createElement(component, props))

// Render the app components without starting the web server.
function collect() {
  const cache = new Map()
  function component(path) {
    if (cache.has(path)) return cache.get(path)
    let source = readFileSync('apps/web/' + path).toString()
    if (path.endsWith('sign-in-city.tsx')) source += '\nexport {City}'
    if (path.endsWith('invite-form.tsx'))
      source =
        source.slice(source.indexOf('function AloneIllustration'), source.indexOf('function Answer(')) +
        '\nexport {AloneIllustration}'
    const { outputText } = ts.transpileModule(source, {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    })
    const exports = {}
    const local = (p) =>
      p.startsWith('@/')
        ? component(p.slice(2))
        : p.startsWith('.')
          ? component(posix.join(posix.dirname(path), p))
          : web(p)
    new Function('require', 'exports', 'StudioArt', outputText)(
      local,
      exports,
      cache.get('components/ui/studio-art.tsx')?.StudioArt,
    )
    cache.set(path, exports)
    return exports
  }
  const ui = (name) => component('components/ui/' + name + '.tsx')
  const theme = readFileSync('apps/web/app/styles/tokens.css')
    .toString()
    .split("[data-theme='light'] {")[1]
    .split('}')[0]
  const cityColors = theme.match(/--(?:city-[\w-]+|hero-top|accent|accent-solid):[^;]+;/g).join('')
  const rows = []
  function add(group, name, markup, source) {
    let svg = markup.slice(markup.indexOf('<svg'), markup.lastIndexOf('</svg>') + 6)
    if (!svg.startsWith('<svg')) throw Error(name)
    const styles =
      '.fill-text{fill:#16151b}.fill-accent{fill:#3355ff}.stroke-text{stroke:#16151b}svg{color:#16151b;--text:#16151b;--side:#fff;--accent-text:#3355ff;--on-accent:white;--line-strong:#999;--bg:#fff;' +
      cityColors +
      '}'
    svg = svg
      .replace(' xmlns="http://www.w3.org/2000/svg"', '')
      .replace(/<svg\s+/, '<svg xmlns="http://www.w3.org/2000/svg" ')
      .replace('>', '><style>' + styles + '</style>')
      .replace(/ width="1em" height="1em"/, '')
    if (!svg.includes('xmlns="http://www.w3.org/2000/svg"')) throw Error('Invalid SVG ' + name)
    rows.push({ group, name, src: data('svg+xml', svg), source })
  }
  const { ProjectCover } = component('components/projects/project-cover.tsx')
  const { motifs } = component('components/projects/project-motifs.ts')
  for (const motif of motifs)
    add('Covers', motif, render(ProjectCover, { motif }), 'components/projects/project-cover.tsx')
  const { StudioArt } = ui('studio-art')
  const { stamps } = component('lib/studio-stamps.ts')
  for (const kind of Object.keys(stamps))
    add('Stamps', kind, render(StudioArt, { kind }), 'components/ui/studio-art.tsx')
  const { EmptyArt, PAGE_ARTS } = ui('empty-art')
  for (const kind of PAGE_ARTS) add('Empty states', kind, render(EmptyArt, { kind }), 'components/ui/empty-art.tsx')
  add('Brand', 'Studio mark', render(ui('dazbee-mark').DazbeeMark, { ringed: true }), 'components/ui/dazbee-mark.tsx')
  add('Scenes', 'Sign-in city', render(component('app/login/sign-in-city.tsx').City), 'app/login/sign-in-city.tsx')
  add(
    'Scenes',
    'Invitation',
    render(component('components/settings/invite-form.tsx').AloneIllustration, { initials: 'DB' }),
    'components/settings/invite-form.tsx',
  )
  const { LibraryCover } = component('components/library/library-cover.tsx')
  for (let i = 0; i < 6; i++)
    add(
      'Brand',
      'Library ' + (i + 1),
      render(LibraryCover, { id: String(i), name: 'Daz Bee' }),
      'components/library/library-cover.tsx',
    )
  const highlight = 'components/brief/prompt-frame.tsx'
  const markup = readFileSync('apps/web/' + highlight)
    .toString()
    .match(/<svg[\s\S]*?<\/svg>/)[0]
  add(
    'Scenes',
    'Highlight',
    markup
      .replaceAll('className', 'class')
      .replaceAll('strokeWidth', 'stroke-width')
      .replaceAll('strokeLinecap', 'stroke-linecap')
      .replaceAll('vectorEffect', 'vector-effect'),
    highlight,
  )
  return rows
}

const current = collect()
const mark = current.find((row) => row.name === 'Studio mark').src
const items = current
  .filter((row) => row.name !== 'Studio mark')
  .map((row) => {
    const file = (row.group + '/' + row.name).toLowerCase().replaceAll(' ', '-') + '.svg'
    return {
      ...row,
      source: 'apps/web/' + row.source,
      before: data('svg+xml', readFileSync('apps/web/artwork/previous/' + file)),
    }
  })

for (const [group, name, source, previous] of [
  ['Daz', 'offline', 'apps/web/public/mascot/offline.svg', 'daz/offline.webp'],
  ['Scenes', 'cold brew', 'apps/web/public/sign-in/cold-brew.svg', 'scenes/cold-brew.webp'],
]) {
  items.push({
    group,
    name,
    source,
    before: data('webp', readFileSync('apps/web/artwork/previous/' + previous)),
    src: data('svg+xml', readFileSync(source)),
  })
}
const output = '.try-it/line-art'
mkdirSync(output, { recursive: true })

const template = readFileSync('tools/line-art/index.html', 'utf8')
writeFileSync(
  output + '/index.html',
  template
    .replace(
      'FONT_DATA',
      readFileSync('apps/web/node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2').toString(
        'base64',
      ),
    )
    .replace('STUDIO_MARK', mark)
    .replace('ARTWORK_DATA', () => JSON.stringify(items).replaceAll('<', '\\u003c')),
)
console.log(items.length + ' pairs in ' + output + '/index.html')
