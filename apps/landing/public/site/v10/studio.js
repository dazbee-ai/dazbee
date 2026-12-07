// The hero's editor furniture: ruler numbers every 100 px, the ruler's cobalt span and two dashed guides
// from the ruler down to the headline, at the selected words' edges, and a size badge that reads the words' real width and height.
const hero = document.querySelector('.hu')
const ruler = hero?.querySelector('[data-ruler]')
const sel = hero?.querySelector('[data-sel]')

if (hero && ruler && sel) {
  const on = ruler.querySelector('[data-ruler-on]')
  const size = sel.querySelector('[data-sel-size]')
  const guides = [...hero.querySelectorAll('[data-guide]')]

  const drawNumbers = (w) => {
    ruler.querySelectorAll('b').forEach((b) => b.remove())
    const frag = document.createDocumentFragment()
    for (let x = 100; x < w; x += 100) {
      const b = document.createElement('b')
      b.style.left = `${x}px`
      b.textContent = String(x)
      frag.append(b)
    }
    ruler.append(frag)
  }

  const measure = () => {
    const heading = sel?.closest('h1')
    if (!sel || !heading) return
    const h = hero.getBoundingClientRect()
    const r = sel.getBoundingClientRect()
    const left = r.left - h.left
    const headTop = heading.getBoundingClientRect().top - h.top
    const rulerBottom = ruler.offsetTop + ruler.offsetHeight
    if (on) {
      on.style.left = `${left}px`
      on.style.width = `${r.width}px`
    }
    for (const g of guides) {
      g.style.left = `${g.dataset.guide === 'l' ? left : left + r.width}px`
      g.style.height = `${Math.max(0, headTop - rulerBottom - 12)}px`
    }
    if (size) size.textContent = `${Math.round(r.width)} × ${Math.round(r.height)}, hug`
    hero.classList.add('is-measured')
  }

  const redraw = () => {
    const rulerWidth = ruler.clientWidth
    measure()
    drawNumbers(rulerWidth)
  }

  document.fonts.ready.then(redraw)
  // The headline's entrance ends at 700 ms; measure again once it has settled.
  setTimeout(measure, 900)
  new ResizeObserver(redraw).observe(hero)
}
