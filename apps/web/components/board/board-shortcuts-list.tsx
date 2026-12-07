'use client'

// The Board's shortcuts list, which `?` opens: the rows of the editor's shortcut table the Board
// shares, with the editor's names and keys, and the Board's own tools, in the editor's groups. A tab
// with view access lists only what it offers.
import { useMemo } from 'react'

import { BOARD_TOOL_ACTIONS, boardShortcutsList } from '@dazbee/editor/board'
import type { ShortcutAction } from '@dazbee/editor/shortcuts'

import { ShortcutsDialog } from '@/components/ui/shortcuts-dialog.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function BoardShortcutsList({
  open,
  onClose,
  canEdit,
}: {
  open: boolean
  onClose: () => void
  canEdit: boolean
}) {
  const t = useMessages()
  const groups = useMemo(
    () =>
      boardShortcutsList({ viewOnly: !canEdit }).map(({ group, rows }) => ({
        group,
        name: t.editor.shortcuts.groups[group],
        rows: rows.map(({ action, keys }) => {
          const tool = BOARD_TOOL_ACTIONS[action]
          const name = tool
            ? t.board.tools[tool]
            : action === 'tidyUp'
              ? t.board.actions.tidyUp
              : t.editor.actions[action as ShortcutAction]
          return { action, keys, name }
        }),
      })),
    [canEdit, t],
  )
  return <ShortcutsDialog open={open} onClose={onClose} groups={groups} />
}
