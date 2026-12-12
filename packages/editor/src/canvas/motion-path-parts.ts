// Shell overlay SVG parts for curved Motion Paths, Bezier tangent handles, and Transform/Slide ghosts.
import { buildPathLut, samplePath } from '@dazbee/renderer'
import type { MotionPathPoint, Point } from '@dazbee/schema'

import type { MotionPathOverlayData } from '../gestures/motion-path/motion-path-drag.ts'
import { type Camera, toScreen } from './camera.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Builds overlay DOM elements for the active layer's Motion Path and/or Transform/Slide ghost handle. */
export function motionPathParts(data: MotionPathOverlayData | null, camera: Camera): HTMLElement[] {
  if (!data) return []
  const { frame, anchor, layerBox, path, selectedWaypoint, ghost } = data
  const screenAt = (dx: number, dy: number): Point =>
    toScreen(camera, { x: frame.x + anchor.x + dx, y: frame.y + anchor.y + dy })

  const root = document.createElement('div')
  root.className = 'dazbee-motion-overlay'
  Object.assign(root.style, {
    position: 'absolute',
    inset: '0',
    pointerEvents: 'none',
    overflow: 'visible',
  })

  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  Object.assign(svg.style, { position: 'absolute', inset: '0', overflow: 'visible' })

  if (ghost) {
    renderGhost(svg, screenAt, layerBox, camera.zoom, ghost)
  }

  if (path && path.points.length >= 2) {
    renderCurve(svg, screenAt, path, selectedWaypoint)
  }

  root.appendChild(svg)
  return [root]
}

function renderGhost(
  svg: SVGSVGElement,
  screenAt: (dx: number, dy: number) => Point,
  layerBox: { width: number; height: number },
  zoom: number,
  ghost: NonNullable<MotionPathOverlayData['ghost']>,
) {
  const origin = screenAt(0, 0)
  const target = screenAt(ghost.dx, ghost.dy)
  const color = ghost.kind === 'transform' ? '#0EA5E9' : ghost.kind === 'enter' ? '#10B981' : '#F43F5E'

  // Dashed ghost outline only for Transform targets when meaningfully displaced (never clutters Slide clips)
  if (ghost.kind === 'transform' && Math.hypot(ghost.dx, ghost.dy) > 8) {
    const rect = document.createElementNS(SVG_NS, 'rect')
    const w = layerBox.width * zoom
    const h = layerBox.height * zoom
    rect.setAttribute('x', String(target.x - w / 2))
    rect.setAttribute('y', String(target.y - h / 2))
    rect.setAttribute('width', String(w))
    rect.setAttribute('height', String(h))
    rect.setAttribute('rx', '2')
    rect.setAttribute('fill', 'none')
    rect.setAttribute('stroke', color)
    rect.setAttribute('stroke-width', '1.25')
    rect.setAttribute('stroke-opacity', '0.75')
    rect.setAttribute('stroke-dasharray', '5 4')
    svg.appendChild(rect)
  }

  // Connector vector line
  const line = document.createElementNS(SVG_NS, 'line')
  line.setAttribute('x1', String(origin.x))
  line.setAttribute('y1', String(origin.y))
  line.setAttribute('x2', String(target.x))
  line.setAttribute('y2', String(target.y))
  line.setAttribute('stroke', color)
  line.setAttribute('stroke-width', '1.5')
  line.setAttribute('stroke-dasharray', '4 3')
  svg.appendChild(line)

  // Draggable target knob with crisp white halo and compact label
  const halo = document.createElementNS(SVG_NS, 'circle')
  halo.setAttribute('cx', String(target.x))
  halo.setAttribute('cy', String(target.y))
  halo.setAttribute('r', '8.5')
  halo.setAttribute('fill', '#FFFFFF')
  halo.setAttribute('opacity', '0.85')
  svg.appendChild(halo)

  const handle = document.createElementNS(SVG_NS, 'circle')
  handle.setAttribute('cx', String(target.x))
  handle.setAttribute('cy', String(target.y))
  handle.setAttribute('r', '6')
  handle.setAttribute('fill', '#FFFFFF')
  handle.setAttribute('stroke', color)
  handle.setAttribute('stroke-width', '2')
  svg.appendChild(handle)

  if (ghost.label) {
    const pill = document.createElementNS(SVG_NS, 'rect')
    const labelW = Math.max(40, ghost.label.length * 6.5 + 12)
    pill.setAttribute('x', String(target.x - labelW / 2))
    pill.setAttribute('y', String(target.y - 26))
    pill.setAttribute('width', String(labelW))
    pill.setAttribute('height', '16')
    pill.setAttribute('rx', '8')
    pill.setAttribute('fill', color)
    svg.appendChild(pill)

    const text = document.createElementNS(SVG_NS, 'text')
    text.setAttribute('x', String(target.x))
    text.setAttribute('y', String(target.y - 14.5))
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute('fill', '#FFFFFF')
    text.setAttribute('font-size', '10')
    text.setAttribute('font-weight', '600')
    text.setAttribute('font-family', 'ui-sans-serif, system-ui, sans-serif')
    text.textContent = ghost.label
    svg.appendChild(text)
  }
}

function renderCurve(
  svg: SVGSVGElement,
  screenAt: (dx: number, dy: number) => Point,
  path: NonNullable<MotionPathOverlayData['path']>,
  selectedWaypoint: number | null,
) {
  const { points, closed } = path
  const segCount = closed ? points.length : points.length - 1
  const first = points[0] as MotionPathPoint
  const p0 = screenAt(first.x, first.y)
  const dParts: string[] = [`M ${p0.x} ${p0.y}`]

  for (let i = 0; i < segCount; i++) {
    const a = points[i] as MotionPathPoint
    const b = points[(i + 1) % points.length] as MotionPathPoint
    const c1 = screenAt(a.x + a.outX, a.y + a.outY)
    const c2 = screenAt(b.x + b.inX, b.y + b.inY)
    const end = screenAt(b.x, b.y)
    dParts.push(`C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`)
  }
  if (closed) dParts.push('Z')

  const spline = document.createElementNS(SVG_NS, 'path')
  spline.setAttribute('d', dParts.join(' '))
  spline.setAttribute('fill', 'none')
  spline.setAttribute('stroke', '#F59E0B')
  spline.setAttribute('stroke-width', '2')
  spline.setAttribute('stroke-dasharray', '6 4')
  svg.appendChild(spline)

  // Direction chevrons at 25%, 50%, 75% along arc-length
  const lut = buildPathLut(path)
  if (lut.totalLength > 16) {
    for (const frac of [0.25, 0.5, 0.75]) {
      const s = samplePath(lut, frac)
      const pt = screenAt(s.dx, s.dy)
      const chev = document.createElementNS(SVG_NS, 'path')
      chev.setAttribute('d', 'M -4 -3.5 L 2 0 L -4 3.5')
      chev.setAttribute('fill', 'none')
      chev.setAttribute('stroke', '#F59E0B')
      chev.setAttribute('stroke-width', '1.75')
      chev.setAttribute('stroke-linecap', 'round')
      chev.setAttribute('stroke-linejoin', 'round')
      chev.setAttribute('transform', `translate(${pt.x} ${pt.y}) rotate(${s.angleDeg})`)
      svg.appendChild(chev)
    }
  }

  // Tangent handles for the selected waypoint
  if (selectedWaypoint !== null && points[selectedWaypoint]) {
    const wp = points[selectedWaypoint]
    const center = screenAt(wp.x, wp.y)
    for (const [hx, hy] of [
      [wp.inX, wp.inY],
      [wp.outX, wp.outY],
    ] as const) {
      if (Math.hypot(hx, hy) <= 0.5) continue
      const h = screenAt(wp.x + hx, wp.y + hy)
      const stem = document.createElementNS(SVG_NS, 'line')
      stem.setAttribute('x1', String(center.x))
      stem.setAttribute('y1', String(center.y))
      stem.setAttribute('x2', String(h.x))
      stem.setAttribute('y2', String(h.y))
      stem.setAttribute('stroke', '#F59E0B')
      stem.setAttribute('stroke-width', '1.25')
      svg.appendChild(stem)

      const diamond = document.createElementNS(SVG_NS, 'rect')
      diamond.setAttribute('x', String(h.x - 3.5))
      diamond.setAttribute('y', String(h.y - 3.5))
      diamond.setAttribute('width', '7')
      diamond.setAttribute('height', '7')
      diamond.setAttribute('fill', '#FFFFFF')
      diamond.setAttribute('stroke', '#F59E0B')
      diamond.setAttribute('stroke-width', '1.5')
      diamond.setAttribute('transform', `rotate(45 ${h.x} ${h.y})`)
      svg.appendChild(diamond)
    }
  }

  // Waypoint dots
  for (let i = 0; i < points.length; i++) {
    const wp = points[i] as MotionPathPoint
    const pos = screenAt(wp.x, wp.y)
    const active = i === selectedWaypoint
    const dot = document.createElementNS(SVG_NS, 'circle')
    dot.setAttribute('cx', String(pos.x))
    dot.setAttribute('cy', String(pos.y))
    dot.setAttribute('r', active ? '6' : '4.5')
    dot.setAttribute('fill', active ? '#F59E0B' : '#FFFFFF')
    dot.setAttribute('stroke', active ? '#FFFFFF' : '#F59E0B')
    dot.setAttribute('stroke-width', '2')
    svg.appendChild(dot)
  }
}
