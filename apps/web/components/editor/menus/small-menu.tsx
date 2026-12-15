'use client'

// The small menu by the selection: lock, duplicate, delete and hide, which act on the selected
// layers in their own frame and never on their linked copies, and ⋯ for the full menu. Delete is
// greyed, saying why, on a layer locked against deleting. The menu sits above the selection, below
// it when the place above is covered, as by a frame's label, and under the top islands when there
// is room neither side, as when the selection fills the stage; only then does it move sideways,
// never off the selection (small-menu-place). It keeps off the islands, the edit panel, the open
// flyout, the bottom controls and the frames' labels, and hides while a gesture runs or Alt shows a
// measure, a pop-up or the right-click menu is open, or the selection is off the stage. ⋯ opens the
// full menu beside it, clear of the open flyout. The wheel over it pans and zooms the stage, as
// over the canvas.
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { type Editor, type ShortcutAction, viewAction } from '@dazbee/editor'
import { isActiveAt } from '@dazbee/renderer'
import { frameIdOf, resolveFrameTimeline } from '@dazbee/schema'

import { arrowAlong, useRovingTab } from '@/components/editor/arrow-keys.ts'
import { CHROME, flyoutReach, menuStartInset, shownBox } from '@/components/editor/chrome.ts'
import { useTarget } from '@/components/editor/edit-panel/target.ts'
import { editState, isPanel, setOpen, useEditState } from '@/components/editor/edit-store.ts'
import { useSelection } from '@/components/editor/editor-hooks.ts'
import { BAR_BUTTON, BAR_TOGGLE } from '@/components/editor/styles.ts'
import { usePlayback } from '@/components/editor/timeline/use-playback.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { useWheelThrough } from '@/components/editor/wheel-through.ts'
import {
  CopyIcon,
  DotsThreeIcon,
  EyeIcon,
  EyeSlashIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { MENU_ITEM_GREYED } from '@/components/ui/looks.ts'
import { Menu, MENU_EDGE, type MenuPlace, WIDE_MENU } from '@/components/ui/menu.tsx'
import { sheetTopIn, useSheetTop } from '@/components/ui/sheet-top.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { type Box, CLEAR, smallMenuPlace } from '@/lib/editor/small-menu-place.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf, format } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { LayerActions } from './layer-actions.tsx'

type Place = { left: number; top: number }
/**
 * Where the full menu opens: beside the small menu on its end or start side, or under it; how far
 * from the window's start edge it keeps, past the open flyout; and where it lies from ⋯.
 */
type FullMenuPlace = {
  side: 'end' | 'start' | 'under'
  startInset: number
  /** How far the small menu reaches past ⋯ on the side the menu opens, in pixels. */
  beside: number
  /** How far along that side the menu's start lies from ⋯'s, in pixels. */
  along: number
}

/** Pixels between the small menu and the full menu. */
const MENU_GAP = 8
/**
 * A round button of the pill, its focus ring drawn inside it so the ring stays inside the pill;
 * important, as the app's own focus ring sits outside every control.
 */
const PILL_BUTTON = 'rounded-full px-1.5 focus-visible:outline-offset-[-2px]!'

/** The pieces of chrome the menu keeps off, in the stage's pixels: what shows of them now. */
function obstacles(stage: HTMLElement): Box[] {
  const origin = stage.getBoundingClientRect()
  const selectors = [...CHROME, '[data-toasts] > *', '.stage-overlay .frame-label']
  return selectors
    .flatMap((selector) => [...document.querySelectorAll(selector)])
    .flatMap((el) => {
      const box = shownBox(el)
      if (!box) return []
      return [
        {
          left: box.left - origin.left - CLEAR,
          top: box.top - origin.top - CLEAR,
          right: box.right - origin.left + CLEAR,
          bottom: box.bottom - origin.top + CLEAR,
        },
      ]
    })
}

function placeStyle(place: Place | null): CSSProperties {
  return place
    ? { left: 0, top: 0, transform: `translate3d(${place.left}px, ${place.top}px, 0)`, visibility: 'visible' }
    : { left: 0, top: 0, visibility: 'hidden' }
}

/**
 * Places the menu imperatively via `translate3d` and `visibility` on every `onShown` frame so
 * pan/zoom never triggers React re-renders. Only notifies `onMovedWhileMore` when the full menu is
 * open so its collision placement stays aligned.
 */
function usePlace(editor: Editor, menu: HTMLElement | null, rightClick: boolean, onMovedWhileMore: () => void) {
  const placeRef = useRef<Place | null>(null)
  const open = useEditState((s) => s.open)
  const islandsBottom = useEditState((s) => s.islandsBottom)
  const fullSheet = useEditState((s) => s.fullSheet)
  const isLive = usePlayback(editor, (p) => p.isLive)
  const sheetTop = useSheetTop()
  const popup = open !== null && open !== 'more' && !isPanel(open)
  useEffect(() => {
    const apply = (at: Place | null) => {
      const prev = placeRef.current
      if (prev === at || (prev && at && prev.left === at.left && prev.top === at.top)) return
      placeRef.current = at
      if (!menu) return
      if (at) {
        menu.style.transform = `translate3d(${at.left}px, ${at.top}px, 0)`
        menu.style.visibility = 'visible'
      } else {
        menu.style.visibility = 'hidden'
      }
      if (editState().open === 'more') onMovedWhileMore()
    }
    if (!menu || isLive) {
      apply(null)
      return
    }
    let frame = 0
    const update = () => {
      const rect = editor.selectionRect()
      const stage = menu.offsetParent as HTMLElement | null
      // Hide when the selected layers are all outside their active timeline span at current t.
      const selIds = editor.selection()
      const design = editor.design()
      const t = editor.playback.time()
      const allOffSpan =
        selIds.length > 0 &&
        selIds.every((id) => {
          const node = design.nodes[id]
          const fid = frameIdOf(design, id)
          if (!node || !fid) return false
          const dur = resolveFrameTimeline(design.frames[fid]?.timeline).duration
          return !isActiveAt(node.props.motion, t, dur)
        })
      // The edit panel's full sheet covers the selection, so the menu keeps away with it.
      if (!rect || editor.busy() || !stage || popup || rightClick || fullSheet || allOffSpan) return apply(null)
      const room = { width: stage.clientWidth, height: stage.clientHeight }
      if (rect.x + rect.width < 0 || rect.x > room.width || rect.y + rect.height < 0 || rect.y > room.height)
        return apply(null)
      const width = menu.offsetWidth
      const height = menu.offsetHeight
      const blocked = obstacles(stage)
      // Above the open sheet, else the stage's bottom edge.
      const floor = (sheetTopIn(stage) ?? room.height) - CLEAR
      // Under the top islands.
      const under = editState().islandsBottom + CLEAR
      const at = smallMenuPlace({ rect, width, height, room, blocked, floor, under })
      apply(at)
    }
    // On the next frame, once the menu shows the buttons for the new selection.
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    // A panel, pop-up or flyout that just opened grows into place (its opening animation is
    // shorter than this); look again once it has.
    const settled = setTimeout(update, 260)
    // Each redraw, and a hover or a measure that changes what is drawn over the canvas alone.
    const stop = editor.onShown(update)
    const stopSelection = editor.onSelection(later)
    const resize = new ResizeObserver(later)
    resize.observe(menu)
    // A gesture or a text range can end with nothing drawn again: look once the pointer or a key is let go.
    window.addEventListener('pointerup', later)
    window.addEventListener('keyup', later)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settled)
      stop()
      stopSelection()
      resize.disconnect()
      window.removeEventListener('pointerup', later)
      window.removeEventListener('keyup', later)
    }
  }, [editor, menu, popup, rightClick, islandsBottom, sheetTop, open, fullSheet, isLive, onMovedWhileMore])
  return placeRef
}

/**
 * Where the full menu opens: beside the small menu on its end side when there
 * is room for it and the widest menu beside its rows, else on its start side, kept off the open
 * flyout; under it, centred, when neither side has room. Under it, the menu keeps off the flyout
 * only when the room past the flyout holds it. It hangs from ⋯
 * (`more`), so each place is measured from ⋯ to the small menu's edges. Measured once the full menu
 * shows, and again as the small menu or the window changes.
 */
function useFullMenuPlace(
  menu: HTMLElement | null,
  more: HTMLElement | null,
  shown: boolean,
  movedTick: number,
  rtl: boolean,
): MenuPlace {
  const [at, setAt] = useState<FullMenuPlace>({ side: 'end', startInset: MENU_EDGE, beside: 0, along: 0 })
  const islandsBottom = useEditState((s) => s.islandsBottom)
  // Bumped while the full menu is shown but not yet in the page: its portal puts it there a render later.
  const [looked, setLooked] = useState(0)
  useLayoutEffect(() => {
    if (!menu || !more || !shown) return
    const content = document.querySelector<HTMLElement>('[data-testid="bar-more-menu"]')
    if (!content) {
      const frame = requestAnimationFrame(() => setLooked((n) => n + 1))
      return () => cancelAnimationFrame(frame)
    }
    const update = () => {
      const width = document.documentElement.clientWidth
      const reach = flyoutReach(rtl)
      const anchor = menu.getBoundingClientRect()
      const dots = more.getBoundingClientRect()
      const need = content.offsetWidth + MENU_GAP
      // Beside it on its end side only with room for the widest menu beside its rows too, which opens that way.
      const endRoom = (rtl ? anchor.left - MENU_EDGE : width - MENU_EDGE - anchor.right) - WIDE_MENU - MENU_GAP
      const startRoom = rtl ? width - reach - anchor.right : anchor.left - reach
      const side = endRoom >= need ? 'end' : startRoom >= need ? 'start' : 'under'
      // Under it, centred, its room past the flyout is the window's width past it.
      const room = side === 'end' ? endRoom : side === 'start' ? startRoom : width - MENU_EDGE - reach
      const startInset = menuStartInset(reach, room, content.offsetWidth)
      // From ⋯ to the small menu's edge the menu opens past, and along it to where the menu lines up.
      const [left, right] = [dots.left - anchor.left, anchor.right - dots.right]
      const beside = side === 'under' ? anchor.bottom - dots.bottom : (side === 'end') !== rtl ? right : left
      const along =
        side === 'under'
          ? Math.round(anchor.left - dots.left + (anchor.width - content.offsetWidth) / 2)
          : anchor.top - dots.top
      setAt((now) =>
        now.side === side && now.startInset === startInset && now.beside === beside && now.along === along
          ? now
          : { side, startInset, beside, along },
      )
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [menu, more, shown, movedTick, rtl, looked])
  const under = at.side === 'under'
  // Wholly inside the room between the top islands, the bottom controls and the open flyout,
  // even moving off ⋯.
  return {
    side: under ? 'bottom' : rtl !== (at.side === 'start') ? 'left' : 'right',
    align: 'start',
    sideOffset: MENU_GAP + at.beside,
    alignOffset: at.along,
    sticky: 'always',
    collisionPadding: {
      top: islandsBottom + 8,
      bottom: 72,
      left: rtl ? MENU_EDGE : at.startInset,
      right: rtl ? at.startInset : MENU_EDGE,
    },
  }
}

export function SmallMenu({ editor, rightClick }: { editor: Editor; rightClick: boolean }) {
  const t = useMessages()
  const b = t.editor.bar
  const ids = useSelection(editor)
  const selected = useTarget(editor, ids, 'held places')
  const [menu, setMenu] = useState<HTMLDivElement | null>(null)
  const [movedTick, setMovedTick] = useState(0)
  const onMovedWhileMore = useCallback(() => setMovedTick((n) => n + 1), [])
  const placeRef = usePlace(editor, menu, rightClick, onMovedWhileMore)
  useWheelThrough(menu)
  const moreOpen = useEditState((s) => s.open === 'more')
  const [more, setMore] = useState<HTMLButtonElement | null>(null)
  const rtl = dirOf(useLocale()) === 'rtl'
  const focused = useRovingTab(menu)
  const fullMenu = useFullMenuPlace(menu, more, moreOpen, movedTick, rtl)
  const [toldWhy, setToldWhy] = useState(false)
  // A tab that may only view keeps the buttons whose action only looks (`viewAction`, C35): ⋯ alone.
  const viewOnly = useViewOnly()
  const shows = (action: ShortcutAction) => !viewOnly || viewAction(action)
  if (!selected) return null
  const { target, design } = selected
  // Delete does nothing to a layer locked against deleting, or holding one: it is greyed, saying so.
  const undeletable = editor.linkedMenu()?.delete !== 'ready' ? b.linked.why.selectionLocked : null
  const locked = target.ids.every((id) => {
    const lock = design.nodes[id]?.lock
    return Boolean(lock && Object.values(lock).some(Boolean))
  })
  const hidden = target.props.every((props) => props.visible === false)
  const withKey = (label: string, action: Parameters<typeof keyOf>[0]) =>
    format(t.editor.arrange.withKey, { label, key: keyOf(action, { design, ids: target.ids }) })
  return (
    <div
      ref={setMenu}
      role="toolbar"
      aria-label={b.smallMenu}
      data-testid="small-menu"
      onKeyDown={arrowAlong}
      onFocus={focused}
      style={placeStyle(placeRef.current)}
      className="absolute z-20 flex items-center gap-0.5 rounded-full surface-frost p-1"
    >
      {shows('lock') && (
        <button
          type="button"
          data-bar-item
          data-testid="small-lock"
          aria-label={locked ? b.unlock : b.lock}
          title={withKey(locked ? b.unlock : b.lock, 'lock')}
          aria-pressed={locked}
          onClick={() => editor.setLocked(target.ids, !locked)}
          className={cn(BAR_TOGGLE, PILL_BUTTON)}
        >
          {locked ? (
            <LockSimpleIcon size={16} weight="fill" aria-hidden />
          ) : (
            <LockSimpleOpenIcon size={16} aria-hidden />
          )}
        </button>
      )}
      {shows('duplicate') && (
        <button
          type="button"
          data-bar-item
          data-testid="small-duplicate"
          aria-label={t.editor.actions.duplicate}
          title={withKey(t.editor.actions.duplicate, 'duplicate')}
          onClick={() => editor.perform('duplicate')}
          className={cn(BAR_BUTTON, PILL_BUTTON)}
        >
          <CopyIcon size={16} aria-hidden />
        </button>
      )}
      {!shows('delete') ? null : undeletable ? (
        <Tooltip label={undeletable} open={toldWhy} onOpenChange={setToldWhy}>
          <button
            type="button"
            data-bar-item
            data-testid="small-delete"
            aria-label={t.editor.actions.delete}
            aria-disabled="true"
            aria-description={undeletable}
            // A tap shows why, as the pointer resting on it does.
            onClick={(event) => {
              event.preventDefault()
              setToldWhy(true)
            }}
            className={cn(BAR_BUTTON, PILL_BUTTON, MENU_ITEM_GREYED)}
          >
            <TrashIcon size={16} aria-hidden />
          </button>
        </Tooltip>
      ) : (
        <button
          type="button"
          data-bar-item
          data-testid="small-delete"
          aria-label={t.editor.actions.delete}
          title={withKey(t.editor.actions.delete, 'delete')}
          onClick={() => editor.perform('delete')}
          className={cn(BAR_BUTTON, PILL_BUTTON)}
        >
          <TrashIcon size={16} aria-hidden />
        </button>
      )}
      {shows('hide') && (
        <button
          type="button"
          data-bar-item
          data-testid="small-hide"
          aria-label={hidden ? b.show : b.hide}
          title={withKey(hidden ? b.show : b.hide, 'hide')}
          aria-pressed={hidden}
          onClick={() => editor.setHidden(target.ids, !hidden)}
          className={cn(BAR_TOGGLE, PILL_BUTTON)}
        >
          {hidden ? <EyeSlashIcon size={16} weight="fill" aria-hidden /> : <EyeIcon size={16} aria-hidden />}
        </button>
      )}
      <Menu
        trigger={
          <button
            ref={setMore}
            type="button"
            data-bar-item
            aria-label={b.more}
            title={b.more}
            data-testid="bar-more"
            className={cn(BAR_BUTTON, PILL_BUTTON)}
          >
            <DotsThreeIcon size={18} weight="bold" aria-hidden />
          </button>
        }
        open={moreOpen}
        onOpenChange={(to) => {
          // A row that opened something else keeps it open.
          if (to) setOpen('more')
          else if (editState().open === 'more') setOpen(null)
        }}
        label={b.more}
        testId="bar-more-menu"
        place={fullMenu}
        className="w-80"
      >
        <LayerActions editor={editor} ids={ids} onDone={() => setOpen(null)} />
      </Menu>
    </div>
  )
}
