// Builds the animation mocks into the live editor page. Only reads the page to find where things are.
;(() => {
  const I = (n, cls = '') => (window.ICONS[n] || '').replace('<svg', `<svg class="${cls}"`)
  const el = (html) => {
    const t = document.createElement('template')
    t.innerHTML = html.trim()
    return t.content.firstElementChild
  }
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const byText = (t, root = document) =>
    $$('*', root).find((e) => e.childElementCount === 0 && e.textContent.trim() === t)

  const KIND = {
    enter: ['k-enter', 'TransitionRight'],
    loop: ['k-loop', 'Infinite'],
    exit: ['k-exit', 'LogOut'],
    move: ['k-move', 'Drag'],
    path: ['k-path', 'PathArrow'],
    audio: ['k-audio', 'MusicDoubleNote'],
  }
  const kind = (k) => `<span class="mk-kind ${KIND[k][0]}">${I(KIND[k][1])}</span>`
  const fmt = (s) => s.toFixed(1) + 's'

  // The Story frame's animation, as the timeline and the panel show it. Times in seconds.
  const DURATION = 5
  const LAYERS = [
    { id: 'NEW', icon: 'Text', span: [1.6, 5], clips: [{ k: 'enter', n: 'Fade in', a: 1.8, b: 2.2 }] },
    {
      id: 'New badge',
      icon: 'Circle',
      span: [1.6, 5],
      clips: [
        { k: 'enter', n: 'Spring pop', a: 1.6, b: 2.2 },
        { k: 'path', n: 'Motion path', a: 1.6, b: 2.5 },
        { k: 'loop', n: 'Wiggle', a: 2.5, b: 5, cyc: 0.8 },
      ],
    },
    { id: 'Shop now', icon: 'Text', span: [0, 5], clips: [{ k: 'enter', n: 'Fade in', a: 1.1, b: 1.5 }] },
    {
      id: 'Shop button',
      icon: 'Square',
      span: [0, 5],
      clips: [
        { k: 'enter', n: 'Pop in', a: 1.0, b: 1.4 },
        { k: 'loop', n: 'Pulse', a: 2.4, b: 5, cyc: 1.3 },
      ],
    },
    { id: 'Subhead', icon: 'Text', span: [0, 5], clips: [{ k: 'enter', n: 'Word rise', a: 0.5, b: 1.3 }] },
    {
      id: 'Headline',
      icon: 'Text',
      span: [0, 5],
      sel: true,
      open: true,
      clips: [
        { k: 'enter', n: 'Slide in', a: 0.2, b: 0.8, sel: true },
        { k: 'loop', n: 'Float', a: 0.8, b: 4.4, cyc: 1.2 },
        { k: 'path', n: 'Arc', a: 2.0, b: 2.6 },
        { k: 'exit', n: 'Fade out', a: 4.4, b: 5.0 },
      ],
    },
    { id: 'Can photo', icon: 'MediaVideo', span: [0, 5], clips: [{ k: 'enter', n: 'Zoom in', a: 0, b: 1.2 }] },
  ]

  // ---------- Where things are on the page ----------
  const stage = () => $('main.group\\/stage') || $$('main').find((m) => m.querySelector('canvas'))
  function frameBox(name) {
    const label = $$('.frame-label').find((l) => l.querySelector('.frame-name')?.textContent.trim() === name)
    const sb = stage().getBoundingClientRect()
    const b = label.getBoundingClientRect()
    const [w, h] = label
      .querySelector('.frame-size')
      .textContent.split('×')
      .map((s) => parseFloat(s))
    const width = b.width
    return { x: b.left - sb.left, y: b.bottom - sb.top + 6, w: width, h: (width * h) / w, s: width / w }
  }
  const inFrame = (f, x, y, w, h) => ({ x: f.x + x * f.s, y: f.y + y * f.s, w: w * f.s, h: h * f.s })
  function canvasLayer() {
    let c = $('.mk-canvas')
    if (!c) {
      c = el('<div class="mk mk-canvas"></div>')
      $('.stage-overlay').after(c)
    }
    return c
  }

  // ---------- Edit panel ----------
  function addAnimateTab() {
    const list = $('[data-switcher=true]')
    if (!list || list.querySelector('[data-switcher-tab=animate]')) return
    const layout = list.querySelector('[data-switcher-tab=layout]')
    const tab = layout.cloneNode(true)
    tab.dataset.switcherTab = 'animate'
    tab.id = 'switcher-tab-animate'
    tab.textContent = 'Animate'
    layout.after(tab)
    for (const t of list.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', t === tab ? 'true' : 'false')
  }
  function panelBody(html) {
    const panel = $('#switcher-panel')
    const host = panel.querySelector('[data-overlayscrollbars-contents]') || panel
    host.innerHTML = ''
    host.append(el(`<div class="mk">${html}</div>`))
  }
  const clipRow = (c, opts = {}) => `
    <div class="mk-clip ${c.sel && opts.sel !== false ? 'is-sel' : ''} ${c.off ? 'is-off' : ''}">
      ${kind(c.k)}
      <span class="mk-clip-name">${c.n}</span>
      <span class="mk-clip-time mk-mono">${c.a.toFixed(1)}–${c.b.toFixed(1)}s</span>
      <span class="mk-clip-actions"><button class="mk-icon-btn" aria-label="Turn off">${I(c.off ? 'EyeClosed' : 'Eye')}</button><button class="mk-icon-btn" aria-label="Remove">${I('Trash')}</button></span>
    </div>`
  const curve = (d) =>
    `<svg class="mk-curve" viewBox="0 0 44 28"><line x1="4" y1="24" x2="40" y2="4"/><path d="${d}"/></svg>`
  const EASE_OUT = 'M4 24 C 12 6, 22 4, 40 4'
  const SPRING = 'M4 24 C 8 0, 13 1, 17 6 S 24 4, 27 4.5 S 34 4, 40 4'

  function inspector() {
    return `
      <div class="mk-inspector">
        <div class="mk-row"><span class="mk-label">Style</span><span class="mk-field">${kind('enter')}<span style="flex:1">Slide in</span>${I('NavArrowDown', 'chev')}</span></div>
        <div class="mk-row" style="align-items:flex-start"><span class="mk-label" style="padding-top:.4rem">From</span>
          <div class="mk-pad">
            <button aria-label="Up and left">${I('ArrowDownRight')}</button><button aria-label="Up">${I('ArrowDown')}</button><button aria-label="Up and right">${I('ArrowDownLeft')}</button>
            <button aria-label="Left" aria-pressed="true">${I('ArrowRight')}</button><span class="mid"></span><button aria-label="Right">${I('ArrowLeft')}</button>
            <button aria-label="Down and left">${I('ArrowUpRight')}</button><button aria-label="Down">${I('ArrowUp')}</button><button aria-label="Down and right">${I('ArrowUpLeft')}</button>
          </div>
        </div>
        <div class="mk-row"><span class="mk-label">Distance</span><span class="mk-slider"><span class="tr"></span><span class="fi" style="width:24%"></span><span class="th" style="left:24%"></span></span><span class="mk-num">12%</span></div>
        <div class="mk-pair">
          <span class="mk-field"><span class="mk-fl">Start</span><span class="mk-fv">0.2s</span></span>
          <span class="mk-field"><span class="mk-fl">Length</span><span class="mk-fv">0.6s</span></span>
        </div>
        <div class="mk-row"><span class="mk-label">Ease</span><span class="mk-field mk-ease">${curve(EASE_OUT)}<span style="flex:1">Smooth out</span>${I('NavArrowDown', 'chev')}</span></div>
        <div class="mk-row"><span class="mk-label">Animate by</span><div class="mk-seg" style="flex:1"><button aria-pressed="true">Whole</button><button>Lines</button><button>Words</button><button>Letters</button></div></div>
      </div>`
  }

  // The library: every animation, in four tabs. Tiles already on the layer carry a check.
  const LIB = {
    In: [
      ['Fade in', 'a-fade'],
      ['Slide in', 'a-slide'],
      ['Pop in', 'a-pop'],
      ['Spring pop', 'a-spring'],
      ['Blur in', 'a-blur'],
      ['Wipe in', 'a-wipe'],
      ['Word rise', 'a-rise', 'Aa'],
      ['Typewriter', 'a-type', 'Aa'],
      ['Letter drop', 'a-drop', 'Aa'],
    ],
    Out: [
      ['Fade out', 'o-fade'],
      ['Slide out', 'o-slide'],
      ['Shrink', 'o-shrink'],
      ['Blur out', 'o-blur'],
      ['Wipe out', 'o-wipe'],
      ['Drop out', 'o-drop'],
      ['Word fall', 'o-fall', 'Aa'],
      ['Erase', 'o-erase', 'Aa'],
      ['Letter fly', 'o-fly', 'Aa'],
    ],
    Loop: [
      ['Float', 'l-float'],
      ['Pulse', 'l-pulse'],
      ['Wiggle', 'l-wiggle'],
      ['Spin', 'l-spin'],
      ['Bounce', 'l-bounce'],
      ['Blink', 'l-blink'],
      ['Swing', 'l-swing'],
      ['Shake', 'l-shake'],
      ['Breathe', 'l-breathe'],
    ],
    Path: [
      ['Arc', 'p-arc'],
      ['Curve', 'p-curve'],
      ['Draw your own', 'p-draw'],
    ],
  }
  const chip = (c) => `<button class="mk-chip">${kind(c.k)}<span>${c.n}</span></button>`
  function library({ tab = 'In', applied = [], hover = '' } = {}) {
    const names = applied.map((c) => c.n)
    const tiles = LIB[tab]
      .map(
        ([n, a, t]) =>
          `<div class="mk-preset ${a} ${n === hover ? 'is-hover' : ''} ${names.includes(n) ? 'is-on' : ''}"><span class="mk-stage">${stageOf(t)}</span><span>${n}</span>${names.includes(n) ? `<em class="mk-check">${I('Check')}</em>` : ''}</div>`,
      )
      .join('')
    return `
      ${applied.length ? `<section class="mk-section mk-applied">${applied.map(chip).join('')}</section>` : ''}
      <section class="mk-section mk-lib">
        <div class="mk-seg">${Object.keys(LIB)
          .map((k) => `<button ${k === tab ? 'aria-pressed="true"' : ''}>${k}</button>`)
          .join('')}</div>
        <div class="mk-presets mk-play">${tiles}</div>
      </section>`
  }
  function animateTab({ empty = false, tab = 'In', hover = '' } = {}) {
    addAnimateTab()
    const h = LAYERS.find((l) => l.id === 'Headline')
    panelBody(library({ tab, hover, applied: empty ? [] : h.clips }))
  }
  // Settings take over the whole tab.
  const settingsHead = (c) =>
    `<div class="mk-set-head"><button class="mk-icon-btn" aria-label="Back to all animations">${I('NavArrowLeft')}</button>${kind(c.k)}<span class="mk-set-name">${c.n}</span><button class="mk-icon-btn" aria-label="Remove">${I('Trash')}</button></div>`
  function settingsTab() {
    addAnimateTab()
    const c = LAYERS.find((l) => l.id === 'Headline').clips[0]
    panelBody(`
      ${settingsHead(c)}
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Direction</span></div>
        <div class="mk-pad mk-pad-lg">
          <button aria-label="Up and left">${I('ArrowDownRight')}</button><button aria-label="Up">${I('ArrowDown')}</button><button aria-label="Up and right">${I('ArrowDownLeft')}</button>
          <button aria-label="Left" aria-pressed="true">${I('ArrowRight')}</button><span class="mid"></span><button aria-label="Right">${I('ArrowLeft')}</button>
          <button aria-label="Down and left">${I('ArrowUpRight')}</button><button aria-label="Down">${I('ArrowUp')}</button><button aria-label="Down and right">${I('ArrowUpLeft')}</button>
        </div>
      </section>
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Motion</span></div>
        <div class="mk-row"><span class="mk-label">Distance</span><span class="mk-slider"><span class="tr"></span><span class="fi" style="width:24%"></span><span class="th" style="left:24%"></span></span><span class="mk-num">12%</span></div>
        <div class="mk-row"><span class="mk-label">Ease</span><span class="mk-field mk-ease">${curve(EASE_OUT)}<span style="flex:1">Smooth out</span>${I('NavArrowDown', 'chev')}</span></div>
      </section>
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Timing</span></div>
        <div class="mk-pair">
          <span class="mk-field"><span class="mk-fl">Start</span><span class="mk-fv">0.2s</span></span>
          <span class="mk-field"><span class="mk-fl">Length</span><span class="mk-fv">0.6s</span></span>
        </div>
      </section>
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Text</span></div>
        <div class="mk-seg"><button aria-pressed="true">Whole</button><button>Lines</button><button>Words</button><button>Letters</button></div>
      </section>`)
  }
  const stageOf = (txt) => (txt ? '<u>Aa</u><b>Aa</b>' : '<u></u><i></i>')
  const preset = (n, a, txt) =>
    `<div class="mk-preset ${a}"><span class="mk-stage">${stageOf(txt)}</span><span>${n}</span></div>`

  function picker({ hover = 'Pop in', tab = 'Comes in' } = {}) {
    const add = $$('.mk-icon-btn[aria-label="Add animation"]')[0]
    const b = add.getBoundingClientRect()
    const sets = {
      'Comes in': [
        ['Fade in', 'a-fade'],
        ['Slide in', 'a-slide'],
        ['Pop in', 'a-pop'],
        ['Spring pop', 'a-spring'],
        ['Blur in', 'a-blur'],
        ['Wipe', 'a-wipe'],
        ['Word rise', 'a-rise', 'Aa'],
        ['Typewriter', 'a-type', 'Aa'],
        ['Letter drop', 'a-drop', 'Aa'],
      ],
    }
    const tiles = sets[tab]
      .map(
        ([n, a, t]) =>
          `<div class="mk-preset ${a} ${n === hover ? 'is-hover' : ''}"><span class="mk-stage">${stageOf(t)}</span><span>${n}</span></div>`,
      )
      .join('')
    const pop = el(`
      <div class="mk mk-pop mk-play" style="top:${b.bottom + 6}px; left:${b.right + 4}px; transform:translateX(-100%)">
        <div class="mk-pop-head"><span class="mk-pop-title">Add animation</span><button class="mk-icon-btn" aria-label="Close">${I('Xmark')}</button></div>
        <div class="mk-seg"><button aria-pressed="true">In</button><button>Out</button><button>Loop</button><button>Path</button></div>
        <div class="mk-presets">${tiles}</div>
      </div>`)
    document.body.append(pop)
  }

  // ---------- Mini transport and drawer ----------
  function dock() {
    return $('[data-tool=pen]').parentElement.closest('.absolute') || $('[data-tool=pen]').parentElement
  }
  // The stage's free width: from its left edge to the edit panel.
  function freeWidth() {
    const sb = stage().getBoundingClientRect()
    const ep = document.getElementById('edit-panel')
    return ep ? ep.getBoundingClientRect().left - sb.left : sb.width
  }
  // The tool dock sits at the top of the stage, centred in the free width.
  function dockTop() {
    const dk = dock()
    dk.style.top = '16px'
    dk.style.bottom = 'auto'
    const fw = freeWidth(),
      dw = dk.getBoundingClientRect().width
    dk.style.marginLeft = `${(fw - dw) / 2}px`
    dk.style.marginRight = 'auto'
  }
  // The player pill keeps the dock's old place: bottom centre of the free stage.
  function miniPill({ time = '0.0s', playing = false } = {}) {
    dockTop()
    const pill = el(`
      <div class="mk mk-mini" style="bottom:24px">
        <button class="mk-play-btn" aria-label="${playing ? 'Pause' : 'Play'}">${I(playing ? 'PauseSolid' : 'PlaySolid')}</button>
        <span class="mk-time">${time}<span class="of"> / 5.0s</span></span>
        <span class="mk-divider"></span>
        <button class="mk-pill-btn" aria-label="Open the timeline">${I('Keyframes', 'mk-muted')}Timeline${I('NavArrowUp', 'mk-muted')}</button>
      </div>`)
    stage().append(pill)
    pill.style.left = `${(freeWidth() - pill.getBoundingClientRect().width) / 2}px`
  }

  // Each layer row holds one bar: when the layer is on screen. Its animations sit on their own tracks under it.
  function drawer({ height, time = 1.4, audio = false } = {}) {
    const video = audio
    const st = stage()
    const ROW = 28,
      SUB = 26,
      RULER = 24,
      HDR = 188,
      TRANSPORT = 44
    const rows = []
    for (const l of LAYERS) {
      rows.push({ l })
      if (l.open) for (const c of l.clips) rows.push({ l, c })
    }
    if (audio) rows.push({ audio: true })
    const need = TRANSPORT + RULER + rows.reduce((n, r) => n + (r.c ? SUB : ROW), 0) + 6
    height = height || need
    const d = el(`
      <section class="mk mk-drawer" aria-label="Timeline" style="right:${st.getBoundingClientRect().width - freeWidth()}px; height:${height}px; --row:${ROW}px; --sub:${SUB}px; --ruler:${RULER}px; --hdr:${HDR}px">
        <span class="mk-grip" aria-label="Resize the timeline"></span>
        <div class="mk-transport">
          <button class="mk-icon-btn" aria-label="Back to start">${I('SkipPrev')}</button>
          <button class="mk-play-btn" aria-label="Play">${I('PlaySolid')}</button>
          <span class="mk-tc"><span class="of">${DURATION.toFixed(1)}s</span></span>
          <span class="mk-spacer"></span>
          <button class="mk-icon-btn" aria-label="Zoom out">${I('ZoomOut')}</button>
          <button class="mk-icon-btn" aria-label="Zoom in">${I('ZoomIn')}</button>
          <span class="mk-divider"></span>
          <button class="mk-icon-btn" aria-label="Close the timeline">${I('NavArrowDown')}</button>
        </div>
        <div class="mk-tl">
          <div class="mk-hdrs"></div>
          <div class="mk-lanes"></div>
        </div>
      </section>`)
    st.append(d)
    const hdrs = d.querySelector('.mk-hdrs')
    const lanes = d.querySelector('.mk-lanes')
    const W = lanes.getBoundingClientRect().width
    const PAD = 14
    const pps = (W - PAD * 2 - 40) / DURATION
    const X = (t) => PAD + t * pps

    hdrs.append(el(`<div class="mk-hdr ruler"></div>`))
    const ruler = el(`<div class="mk-ruler"></div>`)
    for (let t = 0; t <= DURATION + 0.31; t += 0.25) {
      const major = Math.abs(t - Math.round(t)) < 0.01
      ruler.append(el(`<span class="mk-tick ${major ? 'major' : ''}" style="left:${X(t)}px"></span>`))
      if (major && t <= DURATION)
        ruler.append(el(`<span class="mk-tick-l" style="left:${X(t)}px">${Math.round(t)}s</span>`))
    }
    lanes.append(ruler)

    for (const r of rows) {
      if (r.audio) {
        hdrs.append(
          el(
            `<div class="mk-hdr is-audio"><span class="tw"></span><span class="ic">${I('MusicDoubleNote')}</span><span class="nm">Summer loop.mp3</span></div>`,
          ),
        )
        const lane = el(`<div class="mk-lane is-audio"></div>`)
        const bar = el(
          `<span class="mk-clipbar k-audio" style="left:${X(0)}px; width:${X(DURATION) - X(0)}px; padding:0"></span>`,
        )
        const wave = el(`<span class="mk-wave"></span>`)
        for (let i = 0; i < 120; i++) {
          const v =
            0.25 +
            0.75 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11)) * (i < 10 ? i / 10 : i > 108 ? (120 - i) / 12 : 1)
          wave.append(el(`<i style="height:${Math.round(v * 100)}%"></i>`))
        }
        bar.append(wave)
        lane.append(bar)
        lanes.append(lane)
        continue
      }
      const l = r.l
      const isVid = video && l.id === 'Can photo'
      if (r.c) {
        // One animation, one track.
        const c = r.c
        const [k, ic] = KIND[c.k]
        hdrs.append(el(`<div class="mk-hdr is-sub"></div>`))
        const lane = el(`<div class="mk-lane is-sub"></div>`)
        const w = X(c.b) - X(c.a)
        lane.append(
          el(
            `<span class="mk-clipbar ${k} ${c.k === 'loop' ? 'loop' : ''} ${c.sel ? 'is-sel' : ''}" style="left:${X(c.a)}px; width:${w}px; ${c.cyc ? `--cyc:${c.cyc * pps - 1}px` : ''}">${I(ic)}${w > 56 ? `<span class="lb">${c.n}</span>` : ''}</span>`,
          ),
        )
        lanes.append(lane)
        continue
      }
      const n = l.clips.length
      hdrs.append(
        el(
          `<div class="mk-hdr ${l.sel ? 'is-sel' : ''}"><span class="tw">${n ? I(l.open ? 'NavArrowDown' : 'NavArrowRight') : ''}</span><span class="ic">${I(isVid ? 'MediaVideo' : l.icon)}</span><span class="nm">${isVid ? 'Can pour video' : l.id}</span>${isVid ? `<button class="mk-mute" aria-label="Sound off">${I('SoundOff')}</button>` : ''}</div>`,
        ),
      )
      const lane = el(`<div class="mk-lane ${l.sel ? 'is-sel' : ''}"></div>`)
      const x0 = X(l.span[0]),
        x1 = X(l.span[1])
      if (isVid) {
        lane.append(
          el(
            `<span class="mk-span" style="left:${x0}px; width:${x1 - x0}px; padding:0; overflow:hidden"><span class="mk-film">${Array.from({ length: 12 }, (_, i) => `<i style="background-image:url(${window.MK_FILM}); background-position:${(i * 9) % 100}% 50%"></i>`).join('')}</span></span>`,
          ),
        )
      } else {
        lane.append(el(`<span class="mk-span" style="left:${x0}px; width:${x1 - x0}px"></span>`))
      }
      if (l.sel) {
        lane.append(el(`<span class="mk-grab" style="left:${x0 + 5}px"></span>`))
        lane.append(el(`<span class="mk-grab" style="left:${x1 - 8}px"></span>`))
      }
      lanes.append(lane)
    }
    lanes.append(el(`<span class="mk-after" style="left:${X(DURATION)}px"></span>`))
    lanes.append(el(`<span class="mk-end" style="left:${X(DURATION)}px"></span>`))
    lanes.append(
      el(`<span class="mk-playhead" style="left:${X(time)}px"><span class="knob">${time.toFixed(1)}s</span></span>`),
    )

    // The dock rises above the drawer; the stage's free area ends at the drawer.
    const dk = dock()
    const fw = freeWidth(),
      dw = dk.getBoundingClientRect().width
    dk.style.marginLeft = `${(fw - dw) / 2}px`
    dk.style.marginRight = 'auto'
    return { X, pps }
  }

  // ---------- Canvas helpers ----------
  function slideGhost() {
    const f = frameBox('Story')
    const box = inFrame(f, 72, 180, 936, 140)
    const dx = 0.12 * 1080 * f.s
    const c = canvasLayer()
    c.append(
      el(
        `<div class="mk-ghost" style="left:${box.x - dx}px; top:${box.y}px; width:${box.w}px; height:${box.h}px"></div>`,
      ),
    )
    const y = box.y - 14
    c.append(
      el(
        `<svg style="position:absolute; inset:0; width:100%; height:100%; overflow:visible"><path class="arrow" d="M ${box.x - dx + 4} ${y} L ${box.x - 2} ${y}"/><path class="arrow" d="M ${box.x - 7} ${y - 4} L ${box.x - 2} ${y} L ${box.x - 7} ${y + 4}"/><circle cx="${box.x - dx}" cy="${y}" r="4" fill="var(--bg)" stroke="var(--stage-accent)" stroke-width="1.5"/></svg>`,
      ),
    )
  }
  function motionPath() {
    const f = frameBox('Story')
    // The badge flies in along a curve from outside the frame's right edge and settles at its spot.
    const end = { x: f.x + (1080 - 260 + 90) * f.s, y: f.y + (1920 - 300 + 90) * f.s }
    const P = (x, y) => ({ x: f.x + x * f.s, y: f.y + y * f.s })
    const start = P(1010, 560),
      mid = P(520, 1240)
    const c1 = P(1010, 900),
      c2 = P(800, 1060)
    const c3 = P(240, 1420),
      c4 = P(560, 1760)
    const c = canvasLayer()
    c.append(
      el(`<svg style="position:absolute; inset:0; width:100%; height:100%; overflow:visible">
      <path class="path" d="M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${mid.x} ${mid.y} S ${c4.x} ${c4.y}, ${end.x} ${end.y}"/>
      <line class="tan" x1="${c2.x}" y1="${c2.y}" x2="${c3.x}" y2="${c3.y}"/>
      <circle class="tan-h" cx="${c2.x}" cy="${c2.y}" r="3"/><circle class="tan-h" cx="${c3.x}" cy="${c3.y}" r="3"/>
      <circle class="wp" cx="${start.x}" cy="${start.y}" r="4.5"/>
      <circle class="wp sel" cx="${mid.x}" cy="${mid.y}" r="5"/>
      <circle class="wp" cx="${end.x}" cy="${end.y}" r="4.5"/>
      <circle cx="${start.x}" cy="${start.y}" r="${90 * f.s}" fill="none" stroke="var(--chart-4)" stroke-width="1.5" stroke-dasharray="3 3"/>
    </svg>`),
    )
  }

  // ---------- Panels for a picked frame, the path, and export ----------
  function frameMotionPanel() {
    const ep = document.getElementById('edit-panel')
    const scroller = [...ep.querySelectorAll('*')].find(
      (e) => /overflow-y-auto/.test(e.className) && e.childElementCount,
    )
    const host = scroller.querySelector('[data-overlayscrollbars-contents]') || scroller
    const card = (n, a, on) =>
      `<div class="mk-preset mk-chor ${a} ${on ? 'is-on' : ''}"><span class="mk-ad"><i class="h"></i><i class="t"></i><i class="b"></i></span><span>${n}</span></div>`
    host.append(
      el(`<div class="mk">
      <section class="mk-section" style="border-top:1px solid var(--line)">
        <div class="mk-head"><span class="mk-title">Animation</span></div>
        <div class="mk-row"><span class="mk-label">Length</span><span class="mk-field"><span class="mk-fv">5.0s</span></span></div>
        <div class="mk-row"><span class="mk-label">Plays</span><div class="mk-seg" style="flex:1"><button aria-pressed="true">Loop</button><button>Once</button></div></div>
      </section>
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Animate everything</span></div>
        <div class="mk-presets mk-play">
          ${card('Energetic', 'c-energetic')}${card('Elegant', 'c-elegant', true)}${card('Snappy', 'c-snappy')}
          ${card('Editorial', 'c-editorial')}${card('Minimal', 'c-minimal')}${card('Dramatic', 'c-dramatic')}
        </div>
        <button class="mk-ghost-btn" style="width:100%">${I('Copy')}Copy to other sizes</button>
      </section></div>`),
    )
  }

  function pathPanel() {
    addAnimateTab()
    const path = LAYERS.find((l) => l.id === 'New badge').clips[1]
    panelBody(`
      ${settingsHead(path)}
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Motion</span></div>
        <div class="mk-row"><span class="mk-label">Ease</span><span class="mk-field mk-ease">${curve(SPRING)}<span style="flex:1">Spring</span>${I('NavArrowDown', 'chev')}</span></div>
        <div class="mk-row"><span class="mk-label">Rotate</span><div class="mk-seg" style="flex:1"><button aria-pressed="true">Stay upright</button><button>Follow path</button></div></div>
      </section>
      <section class="mk-section">
        <div class="mk-head"><span class="mk-title">Timing</span></div>
        <div class="mk-pair">
          <span class="mk-field"><span class="mk-fl">Start</span><span class="mk-fv">1.6s</span></span>
          <span class="mk-field"><span class="mk-fl">Length</span><span class="mk-fv">0.9s</span></span>
        </div>
      </section>`)
  }

  const check = (row, i) =>
    row.querySelectorAll('[role=radio]').forEach((b, j) => {
      b.setAttribute('aria-checked', j === i ? 'true' : 'false')
      b.dataset.state = j === i ? 'checked' : 'unchecked'
    })
  const rowOf = (label) => byText(label).parentElement
  function cloneRow(from, label, options, picked) {
    const row = from.cloneNode(true)
    row.querySelector('*').textContent = label
    row.querySelector('[role=radiogroup]')?.setAttribute('aria-label', label)
    const btns = [...row.querySelectorAll('[role=radio]')]
    btns.forEach((b, i) => {
      if (i >= options.length) b.remove()
      else b.textContent = options[i]
    })
    check(row, picked)
    return row
  }
  function kindRow(video) {
    const ft = rowOf('File type')
    ft.before(cloneRow(ft, 'Kind', ['Still', 'Video'], video ? 1 : 0))
  }
  function exportVideo({ progress = false } = {}) {
    kindRow(true)
    const ft = rowOf('File type'),
      scale = rowOf('Scale'),
      names = rowOf('File names')
    const fresh = cloneRow(ft, 'File type', ['MP4', 'WebM', 'GIF'], 0)
    ft.replaceWith(fresh)
    scale.after(cloneRow(scale, 'Frame rate', ['24', '30', '60'], 1))
    const btn = byText('Export 3 files')
    if (btn) btn.textContent = 'Export 3 videos'
    if (progress) {
      btn.closest('button').replaceWith(
        el(`
        <div class="mk mk-progress">
          <div class="mk-row" style="font-size:.78125rem"><span style="flex:1; font-weight:500">Exporting 2 of 3</span><span class="mk-mono mk-muted">43%</span></div>
          <div class="mk-row"><div class="mk-bar" style="flex:1"><i style="width:43%"></i></div><button class="mk-ghost-btn" style="height:1.75rem">Cancel</button></div>
        </div>`),
      )
    }
  }

  function exportStill() {
    kindRow(false)
    const scale = rowOf('Scale')
    scale.after(cloneRow(scale, 'Moment', ['Final', 'At 1.4s'], 0))
  }

  // ---------- Layers panel marks ----------
  function layerMarks({ offTime = [] } = {}) {
    for (const row of $$('[data-row]')) {
      const name = row.querySelector('.truncate')?.textContent.trim()
      const l = LAYERS.find((x) => x.id === name)
      if (!l || !l.clips.length) continue
      const tail = row.lastElementChild
      tail.prepend(el(`<span class="mk mk-anim-mark" title="Animated">${I('Keyframes')}</span>`))
      if (offTime.includes(name)) row.classList.add('mk-off-time')
    }
  }

  window.MOCK = {
    dockTop,
    animateTab,
    settingsTab,
    picker,
    miniPill,
    drawer,
    slideGhost,
    motionPath,
    frameMotionPanel,
    pathPanel,
    exportVideo,
    exportStill,
    layerMarks,
    frameBox,
  }
})()
