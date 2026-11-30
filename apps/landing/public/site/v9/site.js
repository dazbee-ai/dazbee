// v9.2: the hero's concepts fan out from the brief as the page scrolls; two rows drift sideways
// (and can be dragged or scrolled); the why list swaps its picture. Nothing needs a click.
const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

/* hero fan: --p goes from a loose stack to a wide fan over the first part of the scroll */
;(() => {
  const fan = $('[data-fan]')
  if (!fan) return
  if (still) {
    fan.style.setProperty('--p', 1)
    return
  }
  const set = () => {
    const r = fan.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight * 0.9)))
    fan.style.setProperty('--p', (0.38 + 0.62 * t).toFixed(3))
  }
  setTimeout(set, 120)
  addEventListener('scroll', set, { passive: true })
  addEventListener('resize', set)
})()

/* drifting rows: move a little every frame, pause while hovered, focused or dragged; the content is doubled so it loops */
$$('[data-drift]').forEach((track) => {
  if (still) return
  const speed = track.dataset.drift === 'slow' ? 22 : 30
  let held = false,
    visible = false,
    last = performance.now(),
    x = track.scrollLeft
  const hold = (v) => () => {
    held = v
    x = track.scrollLeft
  }
  track.addEventListener('pointerenter', hold(true))
  track.addEventListener('pointerleave', hold(false))
  track.addEventListener('focusin', hold(true))
  track.addEventListener('focusout', hold(false))
  /* drag with a mouse */
  let down = null
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return
    down = { x: e.clientX, s: track.scrollLeft }
    track.style.cursor = 'grabbing'
  })
  addEventListener('pointermove', (e) => {
    if (down) track.scrollLeft = down.s - (e.clientX - down.x)
  })
  addEventListener('pointerup', () => {
    down = null
    track.style.cursor = ''
    x = track.scrollLeft
  })
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
  }).observe(track)
  const tick = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    const half = track.scrollWidth / 2
    if (visible && !held && !down && !document.hidden) {
      x += speed * dt
      if (x >= half) x -= half
      track.scrollLeft = x
    } else if (track.scrollLeft >= half) {
      track.scrollLeft -= half
      x = track.scrollLeft
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})

/* why: the row under the pointer (or focused) shows its picture */
;(() => {
  const root = $('[data-wy]')
  if (!root) return
  const rows = $$('[data-wy-to]', root),
    pics = $$('[data-wy-for]', root)
  const show = (row) => {
    if (row.classList.contains('is-on')) return
    rows.forEach((r) => r.classList.toggle('is-on', r === row))
    pics.forEach((p) => {
      const on = p.dataset.wyFor === row.dataset.wyTo
      p.hidden = !on
      if (on && !still) {
        p.classList.remove('is-in')
        void p.offsetWidth
        p.classList.add('is-in')
      }
    })
  }
  rows.forEach((r) => {
    r.addEventListener('pointerenter', () => show(r))
    r.addEventListener('focus', () => show(r))
    r.addEventListener('click', () => show(r))
  })
})()

/* v9.6 hero arch, round 3: small finished ads stream along one soft S from the left edge, dip, slide in behind the
   headline, come out under its right end and fall away off the right edge. The track is a Catmull-Rom spline through
   points placed relative to the headline, resampled to equal arc length so the speed is even. Each card leans with
   the track, measured across its own width so turns feel like a carriage on a rail. Cards dissolve as they pass behind
   the words and come back out of them. Phones: a low dome under the buttons. Pointing at a card slows the stream. */
;(() => {
  const root = $('[data-arch]')
  if (!root) return
  const hero = root.parentElement,
    parts = $$('.hu__copy > *', hero),
    h1 = $('.hu__copy h1', hero)
  const all0 = $$('.ha__card', root).map((el) => ({ el, s: 0, on: true }))
  let cards = all0
  /* a frosted band behind the words: the ads slide under it, the glass ramps from clear to frosted and back */
  const veil = document.createElement('div')
  veil.className = 'ha__veil'
  veil.setAttribute('aria-hidden', 'true')
  root.appendChild(veil)
  let X,
    Y,
    Rr,
    N = 0,
    step = 2,
    L = 0,
    loop = 1,
    cw = 1,
    ch = 1,
    box = [],
    words = null,
    speed = 1,
    target = 1,
    last = performance.now(),
    visible = true,
    phone = false,
    edge = 1
  const pow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e)
  const ss = (a, b, v) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  const spline = (P, M) => {
    /* centripetal-ish Catmull-Rom through P, M samples per segment */
    const out = []
    const Q = [P[0], ...P, P[P.length - 1]]
    for (let i = 1; i < Q.length - 2; i++) {
      const [p0, p1, p2, p3] = [Q[i - 1], Q[i], Q[i + 1], Q[i + 2]]
      for (let k = 0; k < M; k++) {
        const t = k / M,
          t2 = t * t,
          t3 = t2 * t
        out.push(
          [0, 1].map(
            (d) =>
              0.5 *
              (2 * p1[d] +
                (-p0[d] + p2[d]) * t +
                (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 +
                (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3),
          ),
        )
      }
    }
    out.push(P[P.length - 1])
    return out
  }
  const layout = () => {
    /* how far the stream has run, as a share of one loop, so a new layout carries on from there */
    const phase = L ? all0[0].s / loop : 0
    const h = hero.getBoundingClientRect()
    const W = h.width
    phone = W < 720
    cw = cards[0].el.offsetWidth || 70
    ch = cw * 1.25
    const rel = (r) => ({ l: r.left - h.left, r: r.right - h.left, t: r.top - h.top, b: r.bottom - h.top })
    const rs = parts.map((el) => rel(el.getBoundingClientRect()))
    let pts
    if (phone) {
      const cb = Math.max(...rs.map((r) => r.b)),
        ry = 110,
        cy = cb + 26 + ch / 2 + ry,
        rx = W * 0.62
      veil.style.display = 'none'
      words = null
      pts = []
      for (let i = 0; i <= 40; i++) {
        const th = Math.PI + 0.25 - (Math.PI + 0.5) * (i / 40)
        pts.push([W / 2 + rx * pow(Math.cos(th), 2 / 2.4), cy - ry * pow(Math.sin(th), 2 / 2.4)])
      }
      pts.unshift([pts[0][0] - cw, pts[0][1] + cw * 0.4])
      pts.push([pts[pts.length - 1][0] + cw, pts[pts.length - 1][1] + cw * 0.4])
    } else {
      /* his drawing, measured against the headline: y in headline heights from its top */
      const H1 = rel(h1.getBoundingClientRect()),
        hh = H1.b - H1.t,
        yy = (f) => H1.t + hh * f
      /* the headline box is wider than its words; use the widest line */
      const rg = document.createRange()
      rg.selectNodeContents(h1)
      const lines = [...rg.getClientRects()].filter((r) => r.width > 2).map(rel)
      const wl = Math.min(...lines.map((r) => r.l)),
        wr = Math.max(...lines.map((r) => r.r))
      words = { l: wl, r: wr, t: H1.t, b: H1.b }
      const ramp = cw * 2.6,
        vt = 0,
        vb = h.height
      veil.style.cssText = `display:block;left:${(wl - ramp).toFixed(1)}px;top:${vt.toFixed(1)}px;width:${(wr - wl + ramp * 2).toFixed(1)}px;height:${(vb - vt).toFixed(1)}px;--ramp:${ramp.toFixed(1)}px`
      const off = cw * 1.4
      pts = [
        [-off, yy(-0.34)],
        [0, yy(-0.16)],
        [wl * 0.5, yy(0.52)],
        [wl - cw * 0.1, yy(0.38)],
        [(wl + wr) / 2, yy(0.62)],
        [wr + cw * 0.15, yy(0.9)],
        [wr + (W - wr) * 0.66, yy(1.6)],
        [W, yy(1.74)],
        [W + off, yy(1.8)],
      ]
    }
    const raw = spline(pts, 120)
    let acc = 0
    const D = [0]
    for (let i = 1; i < raw.length; i++) {
      acc += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1])
      D.push(acc)
    }
    L = acc
    N = Math.ceil(L / step) + 1
    X = new Float32Array(N)
    Y = new Float32Array(N)
    Rr = new Float32Array(N)
    for (let i = 0, j = 0; i < N; i++) {
      const s = Math.min(L, i * step)
      while (j < raw.length - 2 && D[j + 1] < s) j++
      const f = (s - D[j]) / (D[j + 1] - D[j] || 1)
      X[i] = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * f
      Y[i] = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * f
    }
    /* lean = the chord across the card's own width, so the rotation eases through turns */
    const span = Math.max(3, Math.round((cw * 0.55) / step))
    for (let i = 0; i < N; i++) {
      const p = Math.max(0, i - span),
        q = Math.min(N - 1, i + span)
      Rr[i] = Math.atan2(Y[q] - Y[p], X[q] - X[p])
    }
    const gap = cw * (phone ? 1.06 : 1.1)
    const n = Math.min(all0.length, Math.ceil((L + cw) / gap))
    cards = all0.slice(0, n)
    all0.forEach((it, i) => {
      const on = i < n
      if (on !== it.on) {
        it.el.style.display = on ? '' : 'none'
        it.on = on
      }
    })
    loop = Math.max(n * gap, L + cw)
    const g2 = loop / n
    edge = Math.min(L * 0.2, cw * 2.4)
    box = parts
      .filter((el) => el !== h1 || phone)
      .flatMap((el) => {
        const rg = document.createRange()
        rg.selectNodeContents(el)
        const rr = [...rg.getClientRects()].filter((r) => r.width > 2)
        return (rr.length ? rr : [el.getBoundingClientRect()]).map((r) => {
          const q = rel(r)
          return { l: q.l - 10, r: q.r + 10, t: q.t - 6, b: q.b + 6 }
        })
      })
    cards.forEach((it, i) => {
      it.s = (i * g2 + phase * loop) % loop
    })
  }
  const at = (s) => {
    const f = s / step,
      i = Math.max(0, Math.min(N - 2, Math.floor(f))),
      k = f - i
    return [X[i] + (X[i + 1] - X[i]) * k, Y[i] + (Y[i + 1] - Y[i]) * k, Rr[i] + (Rr[i + 1] - Rr[i]) * k]
  }
  const place = (it) => {
    const s = it.s
    if (s >= L) {
      if (it.vis !== false) {
        it.el.style.visibility = 'hidden'
        it.vis = false
      }
      return
    }
    if (it.vis === false) {
      it.el.style.visibility = ''
      it.vis = true
    }
    const [x, y, r] = at(s)
    /* phones fade at the ends of the dome; desktop simply runs off the edges */
    const e = phone ? ss(0, edge, s) * ss(0, edge, L - s) : 1
    /* behind the headline: dissolve over a soft band as the card reaches the words, come back the same way */
    let inside = 0
    if (words) {
      const dx = Math.min(x + cw * 0.5 - words.l, words.r - (x - cw * 0.5)),
        dy = Math.min(y + ch * 0.5 - words.t, words.b - (y - ch * 0.5))
      inside = 0 /* the glass does the hiding now */
    }
    /* never over the lead or the buttons */
    let clear = 1
    const hx = cw * 0.56,
      hy = ch * 0.56
    for (const k of box) {
      const dx = Math.min(x + hx - k.l, k.r - (x - hx)),
        dy = Math.min(y + hy - k.t, k.b - (y - hy))
      if (dx > -24 && dy > -24) clear = Math.min(clear, 1 - ss(-24, 6, Math.min(dx, dy)))
    }
    const o = e * clear * (1 - inside)
    if (o < 0.004) {
      if (it.op !== 0) {
        it.el.style.opacity = 0
        it.op = 0
      }
      return
    }
    const rot = Math.max(-34, Math.min(34, r * 57.2958 * 0.8))
    const sc = (phone ? 0.72 + 0.28 * e : 1) * (1 - inside * 0.14)
    it.el.style.opacity = o.toFixed(3)
    it.op = o
    it.el.style.transform = `translate3d(${(x - cw / 2).toFixed(2)}px, ${(y - ch / 2).toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`
    const bl = inside * 5 + (1 - e) * 3
    it.el.style.filter = bl > 0.05 ? `blur(${bl.toFixed(2)}px)` : ''
  }
  const run = () => {
    layout()
    cards.forEach(place)
  }
  run()
  addEventListener('resize', run)
  if (document.fonts) document.fonts.ready.then(run)
  addEventListener('load', () => {
    run()
    setTimeout(run, 1800)
  })
  if (still) return
  root.addEventListener('pointerover', (e) => {
    if (e.target.closest('.ha__card')) target = 0.12
  })
  root.addEventListener('pointerout', (e) => {
    if (e.target.closest('.ha__card')) target = 1
  })
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
  }).observe(hero)
  /* scroll over the cards and they fling along the track (either way), then coast back to their own pace */
  let fling = 0
  root.addEventListener(
    'wheel',
    (e) => {
      if (!e.target.closest('.ha__card')) return
      e.preventDefault()
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      fling = Math.max(-2600, Math.min(2600, fling + d * (e.deltaMode === 1 ? 40 : 2.4)))
    },
    { passive: false },
  )
  const v = () => (phone ? 44 : 96)
  const tick = (t) => {
    const dt = Math.min(0.034, (t - last) / 1000)
    last = t
    speed += (target - speed) * Math.min(1, dt * 2.4)
    fling *= Math.exp(-dt * 1.6)
    if (Math.abs(fling) < 1) fling = 0
    const ds = (v() * (fling ? Math.max(speed, 0.4) : speed) + fling) * dt
    if (visible && !document.hidden && L)
      for (const it of cards) {
        it.s = (((it.s + ds) % loop) + loop) % loop
        place(it)
      }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()

/* v9.5 dial: what else Dazbee makes, on a turning dial. The item in focus sits level and in ink with its line under
   it; the rest lean away along the curve and fade toward the edges. Click, tab or scroll over it to turn it; after one
   full turn in the same direction, scrolling goes back to the page. While nobody is on it, it moves on by itself. */
;(() => {
  const root = $('[data-dial]')
  if (!root) return
  const dial = $('.dl__dial', root),
    g = $('.dl__ticks g', root)
  const items = $$('.dl__it', root),
    pics = $$('.dl__pic', root),
    descs = items.map((it) => $('.dl__d', it))
  const n = items.length,
    STEP = (13 * Math.PI) / 180
  let pos = 0,
    target = 0,
    R = 600,
    held = false,
    visible = false,
    t0 = performance.now(),
    last = t0
  const wrap = (k) => ((k % n) + n) % n
  /* the dial turns about a centre far to the left: titles sit on the left reading normally, the arc of ticks runs
     down the right side, and items further from focus slide left and lean along the curve */
  let TR = 1000,
    TA = 1
  const ticks = () => {
    const H = dial.clientHeight,
      W = dial.clientWidth,
      phone = innerWidth < 640
    R = phone ? 420 : 640
    const ax = phone ? 40 : 70
    const cx = ax - R,
      cy = H / 2,
      tx = W - (phone ? 14 : 24)
    TR = tx - cx
    TA = R / TR
    const stepA = phone ? 1.6 : 1.2,
      span = Math.asin(Math.min(1, (H / 2 + 30) / TR)) * 57.2958
    let html = ''
    for (let j = -Math.ceil(span / stepA); j <= Math.ceil(span / stepA); j++) {
      const a = j * stepA,
        major = j % 5 === 0
      const th = (a * Math.PI) / 180,
        len = major ? 12 : 6
      const x1 = cx + (TR - len) * Math.cos(th),
        y1 = cy + (TR - len) * Math.sin(th),
        x2 = cx + TR * Math.cos(th),
        y2 = cy + TR * Math.sin(th)
      html += `<line${major ? ' class="is-major"' : ''} x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`
    }
    g.innerHTML = html
    g.style.transformOrigin = `${cx}px ${cy}px`
    g.dataset.major = String(stepA * 5)
    items.forEach((it, i) => it.style.setProperty('--dh', `${descs[i].offsetHeight + 12}px`))
  }
  const draw = () => {
    const push = innerWidth < 640 ? 58 : 52
    items.forEach((it, i) => {
      const k = wrap(i - pos + n / 2) - n / 2
      const phi = k * STEP,
        ak = Math.abs(k)
      const x = R * Math.cos(phi) - R,
        y = R * Math.sin(phi) + Math.max(0, Math.min(1, k)) * push - Math.max(0, Math.min(1, -k)) * 6
      const sc = 1 - Math.min(ak, 1) * 0.2 - Math.max(0, ak - 1) * 0.05
      it.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translateY(-50%) rotate(${(phi * 57.2958).toFixed(3)}deg) scale(${sc.toFixed(4)})`
      it.style.opacity = Math.max(0, 1 - Math.max(0, ak - 0.15) * 0.28).toFixed(3)
      it.style.visibility = ak > 2.95 ? 'hidden' : ''
      descs[i].style.opacity = Math.max(0, 1 - ak * 1.8).toFixed(3)
      it.style.setProperty('--on', Math.max(0, 1 - ak).toFixed(3))
    })
    const M = +g.dataset.major || 6,
      turn = pos * 13 * TA
    g.style.transform = `rotate(${(-(((turn % M) + M) % M)).toFixed(3)}deg)`
  }
  const set = (i, user) => {
    const cur = wrap(Math.round(target))
    let d = i - cur
    if (d > n / 2) d -= n
    if (d < -n / 2) d += n
    target += d
    const on = wrap(Math.round(target))
    items.forEach((it, k) => {
      it.classList.toggle('is-on', k === on)
      $('button', it).setAttribute('aria-pressed', String(k === on))
    })
    pics.forEach((p, k) => p.classList.toggle('is-on', k === on))
    if (user) t0 = performance.now()
    if (still) {
      pos = target
      draw()
    }
  }
  const by = (d) => {
    target += d
    set(wrap(Math.round(target)), true)
  }
  items.forEach((it, i) => {
    const b = $('button', it)
    b.addEventListener('click', () => set(i, true))
    b.addEventListener('focus', () => set(i, true))
  })
  root.addEventListener('pointerenter', () => {
    held = true
  })
  root.addEventListener('pointerleave', () => {
    held = false
    t0 = performance.now()
    run = 0
  })
  /* scroll over the dial turns it, one item per notch; a full turn one way hands scrolling back to the page */
  let acc = 0,
    lastStep = 0,
    run = 0,
    dir = 0
  dial.addEventListener(
    'wheel',
    (e) => {
      const dy = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : 0
      if (!dy) return
      const sgn = Math.sign(dy)
      if (sgn !== dir) {
        dir = sgn
        run = 0
        acc = 0
      }
      if (run >= n - 1) return
      e.preventDefault()
      acc += dy
      const now = performance.now()
      if (Math.abs(acc) > 46 && now - lastStep > 260) {
        by(sgn)
        run++
        acc = 0
        lastStep = now
      }
    },
    { passive: false },
  )
  ticks()
  set(0)
  pos = target
  draw()
  addEventListener('resize', () => {
    ticks()
    draw()
  })
  if (still) return
  new IntersectionObserver(
    ([e]) => {
      visible = e.isIntersecting
      t0 = performance.now()
    },
    { threshold: 0.3 },
  ).observe(root)
  const tick = (t) => {
    const dt = Math.min(0.034, (t - last) / 1000)
    last = t
    if (visible && !held && !document.hidden && t - t0 > 4200) {
      set(wrap(Math.round(target) + 1))
      t0 = t
    }
    if (Math.abs(target - pos) > 0.0003) {
      pos += (target - pos) * (1 - Math.exp(-dt * 7))
      draw()
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()
/* v9.5 sizes: the bento of every size is plain markup and CSS; nothing to run here. */

/* v9.5 small touches: pointer depth on the concept photos, a light on the dark steps, ticks that draw in, soft image
   arrival and the form saying hello when you jump to it. All of it is optional: without JS nothing is hidden. */
;(() => {
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
  if (fine && !still) {
    $$('.sc').forEach((c) => {
      c.addEventListener('pointermove', (e) => {
        const r = c.getBoundingClientRect()
        c.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3))
        c.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3))
      })
      c.addEventListener('pointerleave', () => {
        c.style.setProperty('--px', 0)
        c.style.setProperty('--py', 0)
      })
    })
    $$('.hw__steps > li').forEach((li) =>
      li.addEventListener('pointermove', (e) => {
        const r = li.getBoundingClientRect()
        li.style.setProperty('--mx', `${e.clientX - r.left}px`)
        li.style.setProperty('--my', `${e.clientY - r.top}px`)
      }),
    )
  }
  const cm = $('.cm')
  if (cm && !still && 'IntersectionObserver' in window) {
    $$('.cm__t tr', cm).forEach((tr, i) => tr.style.setProperty('--r', i))
    cm.classList.add('is-pending')
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          cm.classList.add('is-seen')
          io.disconnect()
        }
      },
      { threshold: 0.25 },
    )
    io.observe(cm)
  }
  $$('img').forEach((im) => {
    if (im.complete) return
    im.classList.add('is-loading')
    const done = () => {
      im.classList.add('is-loaded')
      im.classList.remove('is-loading')
    }
    im.addEventListener('load', done, { once: true })
    im.addEventListener('error', done, { once: true })
  })
  $$('a[href="#demo"], a[href$="/#demo"]').forEach((a) =>
    a.addEventListener('click', () => {
      const f = $('.cta .field input')
      if (!f) return
      setTimeout(
        () => {
          f.focus({ preventScroll: true })
          f.classList.remove('is-called')
          void f.offsetWidth
          f.classList.add('is-called')
        },
        still ? 0 : 750,
      )
    }),
  )
})()

/* v9.3 wheel: cards turn slowly around the panel's corner; the one at the top-left of the turn is "on" */
;(() => {
  const root = $('[data-wheel]')
  if (!root) return
  const wheel = $('.mk__wheel', root),
    cards = $$('.mk__card', root),
    names = $$('.mk__names li', root),
    stage = $('.mk__stage', root)
  const N = cards.length,
    step = 360 / N,
    FRONT = 315 /* card angle that sits up and to the left of the corner */
  let r = 0,
    target = null,
    held = false,
    last = performance.now(),
    visible = true,
    on = -1
  const set = () => {
    wheel.style.setProperty('--r', r.toFixed(2) + 'deg')
    let best = 0,
      bd = 999
    cards.forEach((c, i) => {
      let a = (((i * step + r) % 360) + 360) % 360
      const d = Math.min(Math.abs(a - FRONT), 360 - Math.abs(a - FRONT))
      if (d < bd) {
        bd = d
        best = i
      }
    })
    if (best !== on) {
      on = best
      cards.forEach((c, i) => c.classList.toggle('is-on', i === on))
      names.forEach((n, i) => n.classList.toggle('is-on', i === on % names.length))
    }
  }
  const goTo = (i) => {
    let want = FRONT - i * step
    while (want - r > 180) want -= 360
    while (r - want > 180) want += 360
    target = want
  }
  names.forEach((n, i) => {
    n.addEventListener('pointerenter', () => {
      held = true
      goTo(i)
    })
    n.addEventListener('focus', () => {
      held = true
      goTo(i)
    })
    n.addEventListener('pointerleave', () => {
      held = false
    })
    n.addEventListener('blur', () => {
      held = false
    })
  })
  stage.addEventListener('pointerenter', () => {
    held = true
  })
  stage.addEventListener('pointerleave', () => {
    held = false
    target = null
  })
  r = FRONT
  set()
  if (still) return
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
  }).observe(root)
  const tick = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    if (visible && !document.hidden) {
      if (target !== null) {
        r += (target - r) * Math.min(1, dt * 5)
        if (Math.abs(target - r) < 0.05) {
          r = target
          if (!held) target = null
        }
      } else if (!held) r += 7 * dt
      set()
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()

/* v9.3 why list: moves on by itself every few seconds while nobody is pointing at it */
;(() => {
  const list = $('[data-wy-cycle]')
  if (!list || still) return
  const rows = $$('li', list)
  let held = false,
    visible = false,
    t0 = performance.now()
  const T = 5000
  list.style.setProperty('--wy-t', T / 1000 + 's')
  const root = list.closest('[data-wy]')
  root.addEventListener('pointerenter', () => {
    held = true
    list.classList.add('is-held')
  })
  root.addEventListener('pointerleave', () => {
    held = false
    list.classList.remove('is-held')
    t0 = performance.now()
    restart()
  })
  const restart = () => {
    const on = $('li.is-on .wy__bar', list)
    if (on) {
      on.style.animation = 'none'
      void on.offsetWidth
      on.style.animation = ''
    }
  }
  new IntersectionObserver(
    ([e]) => {
      visible = e.isIntersecting
      if (visible) {
        t0 = performance.now()
        restart()
      }
    },
    { threshold: 0.4 },
  ).observe(list)
  const tick = (t) => {
    if (visible && !held && !document.hidden && t - t0 > T) {
      const i = rows.findIndex((r) => r.classList.contains('is-on'))
      rows[(i + 1) % rows.length].click()
      t0 = t
      restart()
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()

/* v9.5 comb: the list and the cells point at the same thing; it moves on by itself while nobody is pointing */
;(() => {
  const root = $('[data-comb]')
  if (!root) return
  const comb = $('.comb', root),
    cells = $$('.comb__cell[data-i]', root),
    names = $$('.mk__names li', root)
  let on = 0,
    held = false,
    visible = false,
    t0 = performance.now()
  const set = (i) => {
    on = i
    cells.forEach((c) => c.classList.toggle('is-on', +c.dataset.i === i))
    names.forEach((n, k) => n.classList.toggle('is-on', k === i))
    comb.classList.add('is-live')
  }
  const hold = (i) => () => {
    held = true
    set(i)
  }
  const free = () => {
    held = false
    t0 = performance.now()
  }
  names.forEach((n, i) => {
    n.addEventListener('pointerenter', hold(i))
    n.addEventListener('focus', hold(i))
    n.addEventListener('pointerleave', free)
    n.addEventListener('blur', free)
  })
  cells.forEach((c) => {
    const i = +c.dataset.i
    c.addEventListener('pointerenter', hold(i))
    c.addEventListener('pointerleave', free)
  })
  set(0)
  if (still) return
  new IntersectionObserver(
    ([e]) => {
      visible = e.isIntersecting
      t0 = performance.now()
    },
    { threshold: 0.3 },
  ).observe(root)
  const tick = (t) => {
    if (visible && !held && !document.hidden && t - t0 > 3600) {
      set((on + 1) % cells.length)
      t0 = t
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()
