// Opens the running editor, puts it in each state, adds the animation mocks, and saves a PNG and a
// standalone HTML per state and theme.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const EDITOR = 'http://localhost:3101/w/dev-workspace/brands/dev-brand-coffee/designs/va65mm13zr1q'
const OUT = process.argv[2] || '/home/user/out'
const only = process.argv[3] ? process.argv[3].split(',') : null
const themes = process.argv[4] ? process.argv[4].split(',') : ['light', 'dark']
mkdirSync(join(OUT, 'img'), { recursive: true })
mkdirSync(join(OUT, 'fonts'), { recursive: true })
const icons = readFileSync('/home/user/scripts/icons.js', 'utf8')
const js = readFileSync('/home/user/scripts/mock.js', 'utf8')
const css = readFileSync('/home/user/scripts/mock.css', 'utf8')

const select = async (p, name) => {
  await p
    .locator('[data-row]')
    .filter({ hasText: new RegExp(`^${name}$`) })
    .first()
    .click()
  await p.waitForTimeout(700)
}
const zoomAt = async (p, x, y, dy) => {
  await p.mouse.move(x, y)
  await p.keyboard.down('Control')
  for (let i = 0; i < dy; i++) {
    await p.mouse.wheel(0, -100)
    await p.waitForTimeout(80)
  }
  await p.keyboard.up('Control')
  await p.waitForTimeout(900)
  console.log('zoom', await p.locator('[data-testid=zoom]').textContent())
}
const panUp = async (p, dy) => {
  await p.mouse.move(760, 450)
  await p.mouse.wheel(0, dy)
  await p.waitForTimeout(800)
}

const STATES = {
  'motion-empty': async (p) => {
    await select(p, 'Headline')
    await p.evaluate(() => MOCK.animateTab({ empty: true }))
  },
  'motion-list': async (p) => {
    await select(p, 'Headline')
    await p.evaluate(() => {
      MOCK.animateTab({ hover: 'Pop in' })
      MOCK.layerMarks()
      MOCK.miniPill()
    })
  },
  'motion-picker': async (p) => {
    await select(p, 'Headline')
    await p.evaluate(() => {
      MOCK.animateTab({ tab: 'Loop', hover: 'Pulse' })
      MOCK.layerMarks()
      MOCK.miniPill()
    })
  },
  'motion-clip': async (p) => {
    await zoomAt(p, 675, 430, 3)
    await select(p, 'Headline')
    await p.evaluate(() => {
      MOCK.settingsTab()
      MOCK.layerMarks()
      MOCK.miniPill()
      MOCK.slideGhost()
    })
  },
  timeline: async (p) => {
    await panUp(p, 200)
    await select(p, 'Headline')
    await p.evaluate(() => {
      MOCK.animateTab()
      MOCK.layerMarks()
      MOCK.drawer({ time: 1.4 })
    })
  },
  'timeline-audio': async (p) => {
    await panUp(p, 200)
    await select(p, 'Headline')
    await p.evaluate(() => {
      MOCK.animateTab()
      MOCK.layerMarks()
      MOCK.drawer({ time: 2.0, audio: true })
    })
  },
  'motion-path': async (p) => {
    await zoomAt(p, 675, 430, 3)
    await select(p, 'New badge')
    await p.evaluate(() => {
      MOCK.pathPanel()
      MOCK.layerMarks()
      MOCK.miniPill({ time: '1.9s' })
      MOCK.motionPath()
    })
  },
  'frame-motion': async (p) => {
    const lb = await p.evaluate(() => {
      const l = [...document.querySelectorAll('.frame-label')].find((x) => x.textContent.includes('Story'))
      const r = l.getBoundingClientRect()
      return { x: r.left + 12, y: r.top + r.height / 2 }
    })
    await p.mouse.click(lb.x, lb.y)
    await p.waitForTimeout(900)
    await p.evaluate(() => {
      MOCK.frameMotionPanel()
      MOCK.layerMarks()
      MOCK.miniPill()
    })
  },
  'export-video': async (p) => {
    await select(p, 'Headline')
    await p.getByRole('button', { name: 'Export' }).click()
    await p.waitForTimeout(900)
    await p.evaluate(() => {
      MOCK.exportVideo()
      MOCK.miniPill()
    })
  },
  'export-progress': async (p) => {
    await select(p, 'Headline')
    await p.getByRole('button', { name: 'Export' }).click()
    await p.waitForTimeout(900)
    await p.evaluate(() => {
      MOCK.exportVideo({ progress: true })
      MOCK.miniPill()
    })
  },
  'export-still': async (p) => {
    await select(p, 'Headline')
    await p.getByRole('button', { name: 'Export' }).click()
    await p.waitForTimeout(900)
    await p.evaluate(() => {
      MOCK.exportStill()
      MOCK.miniPill()
    })
  },
}

const fontFiles = new Map()
async function freeze(p, name) {
  // The canvas becomes a picture of itself, taken with everything drawn over it hidden.
  const HIDE =
    '.stage-overlay, main > header, #edit-panel, .mk-canvas, .mk-mini, .mk-drawer, .mk-pop, [data-radix-popper-content-wrapper], main [data-tool=pen]'
  await p.evaluate((sel) => {
    const dock = document.querySelector('main [data-tool=pen]')?.closest('.absolute')
    for (const e of [...document.querySelectorAll(sel), dock].filter(Boolean)) {
      e.dataset.mkHide = e.style.visibility
      e.style.visibility = 'hidden'
    }
  }, HIDE)
  await p.waitForTimeout(700)
  const cb = await p.evaluate(() => {
    const r = document.querySelector('main canvas').getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })
  await p.screenshot({ path: join(OUT, 'img', `${name}-canvas.png`), clip: cb })
  await p.evaluate(() => {
    for (const e of document.querySelectorAll('[data-mk-hide]')) {
      e.style.visibility = e.dataset.mkHide
      delete e.dataset.mkHide
    }
  })
  // Layer thumbnails are blob URLs: they become data URLs so the file stands alone.
  await p.evaluate(async () => {
    for (const img of document.querySelectorAll('img[src^="blob:"]')) {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth || 40
      c.height = img.naturalHeight || 40
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      img.src = c.toDataURL('image/png')
    }
  })
  const { html, styles, fonts } = await p.evaluate((name) => {
    const c = document.querySelector('main canvas')
    const img = document.createElement('img')
    img.src = `img/${name}-canvas.png`
    img.className = c.className
    img.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; object-fit:none; object-position:top left'
    const doc = document.documentElement.cloneNode(true)
    const cc = doc.querySelector('main canvas')
    cc.replaceWith(img)
    for (const s of doc.querySelectorAll(
      'script, link[rel=preload], link[rel=stylesheet], style, nextjs-portal, link[as=script]',
    ))
      s.remove()
    const styles = [...document.styleSheets]
      .map((s) => {
        try {
          return [...s.cssRules].map((r) => r.cssText).join('\n')
        } catch {
          return ''
        }
      })
      .join('\n')
    const fonts = [...styles.matchAll(/url\("?([^")]+\.woff2)"?\)/g)].map((m) => m[1])
    return { html: '<!DOCTYPE html>\n' + doc.outerHTML, styles, fonts }
  }, name)
  let st = styles
  for (const f of fonts) {
    const file = f.split('/').pop()
    if (!fontFiles.has(f)) {
      const r = await p.request.get(new URL(f, 'http://localhost:3101').href)
      writeFileSync(join(OUT, 'fonts', file), await r.body())
      fontFiles.set(f, file)
    }
    st = st.split(f).join(`fonts/${file}`)
  }
  writeFileSync(join(OUT, 'app.css'), st)
  return html.replace(
    '</head>',
    `<link rel="stylesheet" href="app.css"><style>${css}\nhtml, body { overflow: hidden }</style></head>`,
  )
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
})
for (const theme of themes) {
  for (const [state, setup] of Object.entries(STATES)) {
    if (only && !only.includes(state)) continue
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: theme })
    p.on('pageerror', (e) => console.log(state, 'pageerror', e.message.slice(0, 200)))
    await p.goto(EDITOR, { waitUntil: 'load', timeout: 240000 })
    await p.waitForSelector('[data-row]', { timeout: 120000 })
    await p.waitForTimeout(4500)
    await p.evaluate(() => document.querySelector('nextjs-portal')?.remove())
    await p.addStyleTag({ content: css })
    await p.addScriptTag({
      content:
        icons +
        `\nwindow.MK_FILM='data:image/webp;base64,${readFileSync('/home/user/dazbee-ai/dazbee/mocks/img/4029.webp').toString('base64')}';\n` +
        js,
    })
    try {
      await setup(p)
      await p.evaluate(() => MOCK.dockTop())
    } catch (e) {
      console.log(state, theme, 'failed:', e.message.slice(0, 300))
      await p.close()
      continue
    }
    await p.waitForTimeout(600)
    const name = `${state}-${theme}`
    await p.evaluate(() => document.documentElement.classList.add('mk-still'))
    await p.screenshot({ path: join(OUT, `${name}.png`) })
    await p.evaluate(() => document.documentElement.classList.remove('mk-still'))
    writeFileSync(join(OUT, `${name}.html`), await freeze(p, name))
    console.log('made', name)
    await p.close()
  }
}
await browser.close()
