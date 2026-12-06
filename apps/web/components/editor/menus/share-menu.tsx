'use client'

// The editor's one action at the top end, as in the final mock: a pink Share button. Its menu
// holds Copy link, which copies the design's address and says so in its row, and what leaves the editor, Export
// (#55) and Save as template (#54), each opening its form
// in the same place, with the focus on its first control. They stand over the edit panel: Esc
// closes them first, giving the focus back to Share when it was in them, and never clears the
// selection. A picked
// frame's ⋯ opens Export too, with its frame ticked alone; Esc then gives the focus back to that ⋯.
// While Export is open, Share shows it open as Pages does while open: glass
// under the pressed tint, its icon pink.
import { useEffect, useId, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { onExportAsked } from '@/components/editor/edit-store.ts'
import { useEditorDesign } from '@/components/editor/editor-hooks.ts'
import { Button } from '@/components/ui/button.tsx'
import { BookmarkSimpleIcon, DownloadSimpleIcon, EyeIcon, LinkIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { useMenuClose } from '@/components/ui/menu-close.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { ExportForm } from './export-menu.tsx'
import { TemplateForm } from './template-menu.tsx'

type Open = 'menu' | 'export' | 'template' | null

/** How long Copy link's row says the link was copied, in milliseconds. */
const COPIED_MS = 2000

/** The controls of a form the focus can go to, skipping the close button so the first form field takes focus. */
const FOCUSABLE =
  'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([data-close]), [tabindex]:not([tabindex="-1"])'

/** A Studio menu row inside the Share popover. */
const ROW = `${MENU_ITEM} justify-start`

export function ShareMenu({
  editor,
  workspaceId,
  brandId,
  brandName,
  designName,
  everyBrand,
  forEveryBrand,
  viewOnly = false,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  brandName: string
  designName: string
  /** How this workspace says "every brand": "All clients" in an agency (ADR-0011). */
  everyBrand: string
  /** Whether Save as template offers every brand, which a member limited to some brands can't save for. */
  forEveryBrand: boolean
  /** The tab may only view (C35): Share holds Export alone. */
  viewOnly?: boolean
}) {
  const t = useMessages()
  const { design } = useEditorDesign(editor)
  const [open, setOpen] = useState<Open>(null)
  // The frames Export was asked for from a picked frame's ⋯, each ask its own form; null from Share.
  const [asked, setAsked] = useState<{ frameIds: string[]; key: number } | null>(null)
  // The ⋯ Export was asked from, which Esc gives the focus back to.
  const opener = useRef<HTMLElement | null>(null)
  // A form closes on Esc, before what is under it, or a press outside, giving the focus back to
  // Share, or to the ⋯ Export was asked from.
  const form = open === 'export' || open === 'template'
  const { box, button, overPanelMark } = useMenuClose(form, () => {
    if (document.activeElement === button.current && opener.current?.isConnected) opener.current.focus()
    opener.current = null
    setOpen(null)
  })
  const id = useId()
  // Whether Copy link's row says the link was copied.
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  /** Copies the design's address, without its query or hash. */
  const copyLink = () => {
    const { origin, pathname } = window.location
    void navigator.clipboard
      .writeText(`${origin}${pathname}`)
      .then(() => setCopied(true))
      .catch(() => undefined)
  }

  useEffect(
    () =>
      onExportAsked((frameIds, from) => {
        opener.current = from
        setAsked((was) => ({ frameIds, key: (was?.key ?? 0) + 1 }))
        setOpen('export')
      }),
    [],
  )

  // A form takes the focus as it opens, on its first control.
  useEffect(() => {
    if (open !== 'export' && open !== 'template') return
    box.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
      ?.querySelector<HTMLElement>(FOCUSABLE)
      ?.focus()
  }, [open, id, asked])

  const closeForm = () => {
    if (document.activeElement === button.current && opener.current?.isConnected) opener.current.focus()
    opener.current = null
    setOpen(null)
  }

  return (
    <div ref={box} {...overPanelMark} className="relative flex items-center gap-1.5">
      <Menu
        trigger={
          viewOnly ? (
            <button
              ref={button}
              type="button"
              data-testid="view-only-pill"
              className={cn(
                'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-surface px-4 text-[0.8125rem] font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed',
                FOCUS_RING,
              )}
            >
              <EyeIcon size={16} aria-hidden className="shrink-0 text-muted" />
              <span>{t.editor.statusText.ViewOnly}</span>
            </button>
          ) : (
            <Button
              ref={button}
              variant="outline"
              data-testid="share-open"
              className={cn(
                'h-10 ps-3.5 pe-4.5 text-[0.8125rem] max-sm:size-[34px] max-sm:px-0',
                open === 'menu' && 'bg-hover',
              )}
            >
              <ShareFatIcon
                size={18}
                aria-hidden
                className={cn('rtl:-scale-x-100', open === 'menu' && 'text-accent-text')}
              />
              <span className="max-sm:sr-only">{t.editor.share.open}</span>
            </Button>
          )
        }
        open={open === 'menu'}
        onOpenChange={(to) => {
          // Share closes a form that shows, as it closes its menu.
          if (to && form) return setOpen(null)
          opener.current = null
          setAsked(null)
          if (to) setOpen('menu')
          else if (open === 'menu') setOpen(null)
        }}
        label={t.editor.share.title}
        place={{ side: 'bottom', align: 'end', sideOffset: 8, collisionPadding: 12 }}
        className="w-60"
      >
        <MenuItem
          label={t.editor.exports.open}
          look={ROW}
          testId="export-open"
          onSelect={() => {
            setAsked(null)
            setOpen('export')
          }}
        >
          <DownloadSimpleIcon size={16} aria-hidden className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">{t.editor.exports.open}</span>
        </MenuItem>
        {!viewOnly && (
          <MenuItem
            label={t.editor.templates.open}
            look={ROW}
            testId="template-open"
            onSelect={() => setOpen('template')}
          >
            <BookmarkSimpleIcon size={16} aria-hidden className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1">{t.editor.templates.open}</span>
          </MenuItem>
        )}
        <MenuDivider />
        <MenuItem label={t.editor.share.copyLink} look={ROW} testId="copy-link" keepOpen onSelect={copyLink}>
          <LinkIcon size={16} aria-hidden className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1" aria-live="polite">
            {copied ? t.editor.share.linkCopied : t.editor.share.copyLink}
          </span>
        </MenuItem>
      </Menu>

      {!viewOnly && (
        <Button
          variant={open === 'export' ? 'accent' : 'primary'}
          data-testid="editor-export-pill"
          aria-expanded={open === 'export'}
          onClick={() => {
            opener.current = null
            setAsked(null)
            setOpen((was) => (was === 'export' ? null : 'export'))
          }}
          className="h-10 ps-3.5 pe-4.5 text-[0.8125rem] max-sm:hidden"
        >
          <DownloadSimpleIcon size={18} aria-hidden />
          <span>{t.editor.exports.open}</span>
        </Button>
      )}
      {open === 'export' && (
        <ExportForm
          key={asked?.key ?? 0}
          id={id}
          editor={editor}
          design={design}
          asked={asked?.frameIds}
          onClose={closeForm}
        />
      )}
      {open === 'template' && !viewOnly && (
        <TemplateForm
          id={id}
          editor={editor}
          workspaceId={workspaceId}
          brandId={brandId}
          brandName={brandName}
          designName={designName}
          everyBrand={everyBrand}
          forEveryBrand={forEveryBrand}
          onClose={closeForm}
        />
      )}
    </div>
  )
}
