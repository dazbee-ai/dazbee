'use client'

// The selected layers' own actions, one list for the small menu's ⋯ (the full menu) and the
// right-click menu: Copy ▸ (the layers, their style, or as PNG) and Paste ▸ (the layers or their
// style), duplicate, Copy to other frames ▸ (style, text or the layer, into the linked frames); Group
// and Box side by side, Ungroup for a group or a box, Use as mask or Release mask; Flip horizontal
// and vertical; and, at the bottom, lock, hide and delete in all frames, acting on the layers and
// their linked copies. Select all with same ▸ selects the page's layers with the first one's fill
// or, for a text, its font. Every row runs the same editor action as its shortcut. An item that never applies is left out; one with nothing to
// do is greyed, its tooltip saying why, as Group and Box are while a layer is locked, a flip while
// one is locked against resizing, and Ungroup while the group or box is locked or its box's layout
// would move what it holds. How the layers sit (order, line up, the turn, text direction) is in
// the edit panel's Arrange and the text's Align.

import type { ReactNode } from 'react'

import {
  type Editor,
  matchable,
  SAME_ACTIONS,
  type StageAction,
  type UngroupState,
  viewAction,
  whyNotWrapped,
  type WrapState,
} from '@dazbee/editor'

import { useTarget } from '@/components/editor/edit-panel/target.ts'
import { useSelectionState } from '@/components/editor/editor-hooks.ts'
import { refusalWords } from '@/components/editor/refusal-words.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClipboardIcon,
  CopyIcon,
  EyedropperIcon,
  EyeIcon,
  EyeSlashIcon,
  FilesIcon,
  FrameCornersIcon,
  ImageIcon,
  IntersectSquareIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  PaintBucketIcon,
  SelectionAllIcon,
  SquaresFourIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { MENU_KEY } from '@/components/ui/looks.ts'
import { MenuDivider, MenuItem, MenuSub } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

/** Why an item has nothing to do: the reason the linked-copy items give, by its message. */
type Why = keyof Messages['editor']['bar']['linked']['why']

/** Why Ungroup has nothing to do, or null while it has something to do: a lock in the refusals' words. */
const ungroupWhy = (state: UngroupState, messages: Messages['editor']) =>
  state === 'ready' || state === 'none'
    ? null
    : state === 'placedByLayout'
      ? messages.bar.ungroupMoves
      : refusalWords(state, messages)

/** Why Group and Box have nothing to do, or null while they have something to do: in Arrange and the menus. */
export const wrapWhy = (state: WrapState, messages: Messages['editor']) => {
  const why = whyNotWrapped(state)
  return why && refusalWords(why, messages)
}

/** Leading 15 px icon column so rows with and without icons stay aligned. */
function MenuRowBody({ icon, label, keys }: { icon?: ReactNode; label: string; keys?: string }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <span aria-hidden className="grid size-[15px] shrink-0 place-items-center text-muted">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {keys && <kbd className={MENU_KEY}>{keys}</kbd>}
    </>
  )
}

/**
 * The layers' own actions in Studio groups with dividers, icons, shortcuts, and greyed unavailable
 * rows. Every row runs the same editor action as its shortcut.
 */
export function LayerActions({ editor, ids, onDone }: { editor: Editor; ids: string[]; onDone: () => void }) {
  const t = useMessages()
  const b = t.editor.bar
  const a = t.editor.actions
  const short = t.editor.shortActions
  const selected = useTarget(editor, ids)
  const ungroup = useSelectionState(editor, ids, 'ungroupState')
  const mask = useSelectionState(editor, ids, 'maskState')
  const wrap = useSelectionState(editor, ids, 'wrapState')
  // A tab that may only view keeps the actions that only look or copy.
  const viewOnly = useViewOnly()
  if (!selected) return null
  const { target, design } = selected
  const on = { design, ids: target.ids }
  const run = (action: StageAction) => {
    editor.perform(action)
    onDone()
  }
  const shows = (action: StageAction) => !viewOnly || viewAction(action)
  const linked = editor.linkedMenu()
  if (!linked) return null
  const l = b.linked
  const whyOf = (state: Why | 'ready' | 'hidden') => (state === 'ready' || state === 'hidden' ? null : l.why[state])

  /** A Studio menu row with aligned leading icon column and trailing mono shortcut. */
  const iconRow = (action: StageAction, label: string, why: string | null, icon?: ReactNode, danger = false) =>
    shows(action) && (
      <MenuItem key={action} action={action} label={label} why={why} danger={danger} onSelect={() => run(action)}>
        <MenuRowBody icon={icon} label={label} keys={keyOf(action, on)} />
      </MenuItem>
    )

  /** A plain row inside a submenu. */
  const subRow = (action: StageAction, label: string, why: string | null, danger = false) =>
    shows(action) && (
      <MenuItem
        key={action}
        action={action}
        label={label}
        keys={keyOf(action, on)}
        why={why}
        danger={danger}
        onSelect={() => run(action)}
      />
    )

  const first = design.nodes[target.ids[0] ?? '']
  const same = SAME_ACTIONS.filter(({ by }) => matchable(first, by)).map(({ action }) => action)
  const writes = !viewOnly
  const anyUnlocked = target.ids.some((id) => !design.nodes[id]?.lock)
  const anyVisible = target.ids.some((id) => design.nodes[id]?.props.visible !== false)
  const lockLabel = anyUnlocked ? b.lock : b.unlock
  const hideLabel = anyVisible ? b.hide : b.show
  const forwardWhy = editor.actionReady('bringForward') ? null : b.atFront
  const backwardWhy = editor.actionReady('sendBackward') ? null : b.atBack
  const deleteWhy = editor.actionReady('delete') ? null : b.lockedRow

  return (
    <>
      <MenuItem
        action="copy"
        label={a.copy}
        onSelect={() => {
          if (!document.execCommand('copy')) editor.copyLayers()
          onDone()
        }}
      >
        <MenuRowBody icon={<CopyIcon size={15} />} label={a.copy} keys={keyOf('copy')} />
      </MenuItem>
      {writes && (
        <MenuItem
          action="paste"
          label={a.paste}
          why={editor.canPasteLayers() ? null : l.why.nothingToPaste}
          onSelect={() => {
            editor.pasteLayers()
            onDone()
          }}
        >
          <MenuRowBody icon={<ClipboardIcon size={15} />} label={a.paste} keys={keyOf('paste')} />
        </MenuItem>
      )}
      <MenuItem
        action="copyPng"
        label={a.copyPng}
        why={editor.actionReady('copyPng') ? null : l.why.nothingToCopyPng}
        onSelect={() => {
          editor.copyPng()
          onDone()
        }}
      >
        <MenuRowBody icon={<ImageIcon size={15} />} label={a.copyPng} keys={keyOf('copyPng')} />
      </MenuItem>
      {iconRow('duplicate', a.duplicate, null, <FilesIcon size={15} />)}
      {iconRow('delete', a.delete, deleteWhy, <TrashIcon size={15} />, true)}

      {writes && (
        <>
          <MenuDivider />
          {iconRow('bringForward', a.bringForward, forwardWhy, <ArrowUpIcon size={15} />)}
          {iconRow('sendBackward', a.sendBackward, backwardWhy, <ArrowDownIcon size={15} />)}
        </>
      )}

      {writes && <MenuDivider />}
      {iconRow('group', a.group, wrapWhy(wrap, t.editor), <SelectionAllIcon size={15} />)}
      {target.types.every((type) => type === 'group' || type === 'box') &&
        iconRow('ungroup', a.ungroup, ungroupWhy(ungroup, t.editor), <SquaresFourIcon size={15} />)}
      {mask &&
        iconRow(
          'mask',
          mask.item === 'use' ? a.mask : b.releaseMask,
          mask.why && refusalWords(mask.why, t.editor),
          <IntersectSquareIcon size={15} />,
        )}
      {iconRow('lock', lockLabel, null, anyUnlocked ? <LockSimpleIcon size={15} /> : <LockSimpleOpenIcon size={15} />)}
      {iconRow('hide', hideLabel, null, anyVisible ? <EyeSlashIcon size={15} /> : <EyeIcon size={15} />)}

      {writes && <MenuDivider />}
      {!writes ? null : linked.frames === 0 ? (
        <MenuItem action="copyToFrames" testId="more-copy-to-frames" label={l.copyToFrames} why={l.why.noFrames} caret>
          <MenuRowBody icon={<FrameCornersIcon size={15} />} label={l.copyToFrames} />
        </MenuItem>
      ) : (
        <MenuSub
          label={l.copyToFrames}
          testId="more-copy-to-frames"
          icon={<FrameCornersIcon size={15} />}
          wide
          heading={linked.reach === 1 ? l.toFrame : format(l.toFrames, { n: linked.reach })}
        >
          {subRow('styleToLinked', short.styleToLinked, whyOf(linked.style))}
          {linked.text !== 'hidden' && subRow('textToLinked', short.textToLinked, whyOf(linked.text))}
          {subRow('motionToLinked', short.motionToLinked, whyOf(linked.motion))}
          {subRow('layerToLinked', short.layerToLinked, whyOf(linked.layer))}
          <MenuDivider />
          {subRow(
            'selectLinkedCopies',
            short.selectLinkedCopies,
            linked.select === 'ready'
              ? null
              : l.why[linked.select === 'copiesLocked' ? 'copiesLockedApart' : linked.select],
          )}
          {subRow('lockLinked', linked.lock === 'lock' ? l.lockAll : l.unlockAll, null)}
          {subRow('hideLinked', linked.hide === 'hide' ? l.hideAll : l.showAll, null)}
          {subRow('deleteLinked', a.deleteLinked, whyOf(linked.delete), true)}
        </MenuSub>
      )}
      {iconRow('copyStyle', a.copyStyle, whyOf(linked.copyStyle), <EyedropperIcon size={15} />)}
      {iconRow('pasteStyle', a.pasteStyle, whyOf(linked.pasteStyle), <PaintBucketIcon size={15} />)}
      {same.length > 0 && (
        <MenuSub label={b.selectSame} testId="more-select-same">
          {same.map((action) =>
            subRow(action, short[action], editor.actionReady(action) ? null : b.everyMatchSelected),
          )}
        </MenuSub>
      )}
    </>
  )
}
