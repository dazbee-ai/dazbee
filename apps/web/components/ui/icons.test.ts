import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import * as icons from './icons.tsx'

const render = (icon: icons.Icon) => renderToStaticMarkup(createElement(icon, { size: 18, 'aria-hidden': true }))

it('keeps every toolbar glyph scalable and decorative inside a labelled control', () => {
  for (const [name, icon] of Object.entries(icons)) {
    const svg = render(icon)
    for (const attr of ['<svg', 'width="18"', 'height="18"', 'aria-hidden="true"', 'currentColor'])
      expect(svg, name).toContain(attr)
  }
})

it('distinguishes closely related actions even in icon-only menus', () => {
  for (const [a, b] of [
    [icons.ArrowLineLeftIcon, icons.ArrowLineRightIcon],
    [icons.ArrowLineUpIcon, icons.ArrowLineDownIcon],
    [icons.FlipHorizontalIcon, icons.FlipVerticalIcon],
    [icons.RowsIcon, icons.ColumnsIcon],
    [icons.VariableIcon, icons.RowsIcon],
    [icons.VariableIcon, icons.SquaresFourIcon],
    [icons.SquareIcon, icons.RectangleIcon],
    [icons.StackIcon, icons.FilesIcon],
    [icons.CloudWarningIcon, icons.CloudSlashIcon],
    [icons.TextAaIcon, icons.TextTIcon],
    [icons.SelectionAllIcon, icons.BoundingBoxIcon],
    [icons.DotsSixVerticalIcon, icons.TextLinesIcon],
    [icons.LineSegmentIcon, icons.MinusIcon],
  ] as const)
    expect(render(a)).not.toBe(render(b))
})
