// The hero's editor furniture: ruler numbers every 100 px, the ruler's cobalt span and two dashed guides
// from the ruler down to the headline, at the selected words' edges, and a size badge that reads the words' real width and height.
const hero = document.querySelector('.hu')
const ruler = hero?.querySelector('[data-ruler]')
const sel = hero?.querySelector('[data-sel]')

if (hero && ruler && sel) {
  const on = ruler.querySelector('[data-ruler-on]')
  const size = sel.querySelector('[data-sel-size]')
  const guides = [...hero.querySelectorAll('[data-guide]')]

  const drawNumbers = () => {
    ruler.querySelectorAll('b').forEach((b) => b.remove())
    const w = ruler.clientWidth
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
    const h = hero.getBoundingClientRect()
    const r = sel.getBoundingClientRect()
    const left = r.left - h.left
    const headTop = sel.closest('h1').getBoundingClientRect().top - h.top
    on.style.left = `${left}px`
    on.style.width = `${r.width}px`
    const rulerBottom = ruler.offsetTop + ruler.offsetHeight
    for (const g of guides) {
      g.style.left = `${g.dataset.guide === 'l' ? left : left + r.width}px`
      g.style.height = `${Math.max(0, headTop - rulerBottom - 12)}px`
    }
    size.textContent = `${Math.round(r.width)} × ${Math.round(r.height)}, hug`
    hero.classList.add('is-measured')
  }

  const redraw = () => {
    drawNumbers()
    measure()
  }

  document.fonts.ready.then(redraw)
  // The headline's entrance ends at 700 ms; measure again once it has settled.
  setTimeout(measure, 900)
  new ResizeObserver(redraw).observe(hero)
}
