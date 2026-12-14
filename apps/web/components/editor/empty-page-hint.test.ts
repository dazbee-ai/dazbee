import { createElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { Editor, Tool } from '@dazbee/editor'

import { I18nProvider } from '@/lib/i18n/client.tsx'
import { en } from '@/lib/i18n/en.ts'

import { EmptyPage, EmptyPageHint } from './empty-page-hint.tsx'
import { ViewOnlyProvider } from './view-only.tsx'

/** An editor as the hint reads it: the shown page's frames, and the tool it is told to pick. */
function editorWith(frames: number) {
  const picked: Tool[] = []
  const editor = {
    frames: () => Array.from({ length: frames }, (_, i) => ({ id: `f${i}` })),
    onDraw: () => () => undefined,
    setTool: (tool: Tool) => {
      picked.push(tool)
    },
  } as unknown as Editor
  return { editor, picked }
}

/** The hint's markup in English, in a tab that may edit or, with `viewOnly`, only view. */
const hintHtml = (editor: Editor, viewOnly = false) =>
  renderToStaticMarkup(
    createElement(I18nProvider, {
      locale: 'en',
      children: createElement(ViewOnlyProvider, { value: viewOnly }, createElement(EmptyPageHint, { editor })),
    }),
  )

/** The first element of `tree` whose type is `type`, looking through children and an empty state's action. */
function findElement(tree: ReactNode, type: string, preset?: string): ReactElement<Record<string, unknown>> | null {
  if (!tree || typeof tree !== 'object') return null
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findElement(child as ReactNode, type, preset)
      if (found) return found
    }
    return null
  }
  const element = tree as ReactElement<Record<string, unknown>>
  if (element.type === type && element.props['data-frame-preset'] === preset) return element
  return (
    findElement(element.props.children as ReactNode, type, preset) ??
    findElement(element.props.action as ReactNode, type, preset)
  )
}

describe('EmptyPageHint', () => {
  it('shows nothing while the page has frames', () => {
    expect(hintHtml(editorWith(2).editor)).toBe('')
  })

  it('illustrates each preset with its matching artwork and offers the full size picker', () => {
    const html = hintHtml(editorWith(0).editor)
    expect(html).toContain('Choose a frame size</h2>')
    expect(html.match(/data-frame-preset=/g)).toHaveLength(4)
    for (const id of ['social', 'ad', 'video', 'story']) {
      expect(html).toMatch(new RegExp(`data-frame-preset="${id}"[^>]*><svg[^>]*data-art="${id}"`))
    }
    expect(html).toContain('More sizes</button>')
  })

  it('lets every press but those on the five buttons through to the canvas', () => {
    const html = hintHtml(editorWith(0).editor)
    expect(html).toMatch(/^<div[^>]*class="[^"]*pointer-events-none/)
    expect(html.match(/pointer-events-auto/g)).toHaveLength(5)
    expect(html).toMatch(/<button[^>]*class="[^"]*pointer-events-auto/)
  })

  it('says the page has no frames yet, with no button, in a tab that may only view', () => {
    const html = hintHtml(editorWith(0).editor, true)
    expect(html).toContain('data-art="cards"')
    expect(html).toContain('This page has no frames yet</h2>')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('pointer-events-auto')
  })
})

describe('EmptyPage', () => {
  it('picks the Frame tool when More sizes is pressed, as the dock does', () => {
    const { editor, picked } = editorWith(0)
    const button = findElement(
      EmptyPage({ formats: en.home.studio.formats, words: en.editor.frames, editor }),
      'button',
    )
    expect(button?.props['data-opens']).toBe('addFrame')
    const click = button?.props.onClick as () => void
    click()
    expect(picked).toEqual(['frame'])
  })

  it('adds one named frame at the chosen dimensions', () => {
    const added: unknown[] = []
    const editor = {
      setTool: () => undefined,
      addFrame: (size: unknown, name?: string) => {
        added.push({ size, name })
        return 'frame'
      },
    }
    const tree = EmptyPage({ formats: en.home.studio.formats, words: en.editor.frames, editor })
    const button = findElement(tree, 'button', 'story')
    const click = button?.props.onClick as () => void
    click()
    expect(added).toEqual([{ size: { width: 1080, height: 1920 }, name: 'Story' }])
  })

  it('holds no button when it is given no editor to add a frame in', () => {
    const tree = EmptyPage({ formats: en.home.studio.formats, words: en.editor.frames, editor: null })
    expect(findElement(tree, 'button')).toBeNull()
  })
})
