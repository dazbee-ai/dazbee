'use client'

// Google Sheets / Excel-style spreadsheet interaction hook:
// - Single-click selects cells; click-and-drag or Shift+Click/Shift+Arrows selects rectangular ranges.
// - Double-click, Enter, F2, or typing any printable key enters Edit mode cleanly.
// - Ctrl/Cmd+C copies TSV, Ctrl/Cmd+X cuts TSV, Ctrl/Cmd+V pastes blocks (or fills a selected range
//   with a single copied value), Ctrl/Cmd+A selects all cells, Backspace/Delete clears selection,
//   and dragging the bottom-end corner handle fills across rows.
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'

import {
  type CellCoord,
  type CellRange,
  isSingleCellRange,
  normalizeRange,
  parseTsvClipboard,
  serializeTsvClipboard,
} from './clipboard.ts'

function isEditableInput(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  return (
    (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'button') ||
    el instanceof HTMLTextAreaElement
  )
}

function isInteractiveControl(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return Boolean(el.closest('button, input, select, textarea, a, label, [role="switch"], [role="combobox"]'))
}

export interface EditingState {
  row: number
  col: number
  initialValue: string | null
}

export interface SpreadsheetCallbacks {
  rowCount: number
  colCount: number
  readOnly: boolean
  isRtl: boolean
  containerRef: RefObject<HTMLDivElement | null>
  scrollToRow: (rowIndex: number) => void
  getCellText: (row: number, col: number) => string
  onPasteMatrix?: (startRow: number, startCol: number, matrix: string[][]) => void
  onFillRange?: (source: CellRange, target: CellRange) => void
  onClearRange?: (range: CellRange) => void
  onActiveRowChange?: (rowIndex: number) => void
}

export function useSpreadsheet({
  rowCount,
  colCount,
  readOnly,
  isRtl,
  containerRef,
  scrollToRow,
  getCellText,
  onPasteMatrix,
  onFillRange,
  onClearRange,
  onActiveRowChange,
}: SpreadsheetCallbacks) {
  const [anchor, setAnchor] = useState<CellCoord | null>(null)
  const [focus, setFocus] = useState<CellCoord | null>(null)
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [fillTargetRow, setFillTargetRow] = useState<number | null>(null)
  const [isDraggingRange, setIsDraggingRange] = useState(false)
  const draggingSelect = useRef(false)
  const draggingFill = useRef(false)

  const clampedAnchor =
    anchor && rowCount > 0 && colCount > 0
      ? { row: Math.min(anchor.row, rowCount - 1), col: Math.min(anchor.col, colCount - 1) }
      : null
  const clampedFocus =
    focus && rowCount > 0 && colCount > 0
      ? { row: Math.min(focus.row, rowCount - 1), col: Math.min(focus.col, colCount - 1) }
      : clampedAnchor

  const selection = clampedAnchor && clampedFocus ? normalizeRange(clampedAnchor, clampedFocus) : null
  const fillPreview: CellRange | null =
    selection && fillTargetRow !== null && (fillTargetRow > selection.r2 || fillTargetRow < selection.r1)
      ? {
          r1: Math.min(selection.r1, fillTargetRow),
          r2: Math.max(selection.r2, fillTargetRow),
          c1: selection.c1,
          c2: selection.c2,
        }
      : null

  const focusCellDom = useCallback(
    (coord: CellCoord) => {
      scrollToRow(coord.row)
      requestAnimationFrame(() => {
        const td = containerRef.current?.querySelector<HTMLElement>(
          `td[data-grid-row="${coord.row}"][data-grid-col="${coord.col}"]`,
        )
        td?.focus({ preventScroll: true })
      })
    },
    [containerRef, scrollToRow],
  )

  const selectCell = useCallback(
    (row: number, col: number, extend = false) => {
      if (row < 0 || col < 0 || row >= rowCount || col >= colCount) return
      if (extend && clampedAnchor) {
        setFocus({ row, col })
      } else {
        setAnchor({ row, col })
        setFocus({ row, col })
      }
      onActiveRowChange?.(row)
    },
    [rowCount, colCount, clampedAnchor, onActiveRowChange],
  )

  const startEditing = useCallback(
    (row: number, col: number, initialValue: string | null = null) => {
      if (readOnly || row < 0 || col < 0 || row >= rowCount || col >= colCount) return
      setAnchor({ row, col })
      setFocus({ row, col })
      setEditing({ row, col, initialValue })
      onActiveRowChange?.(row)
    },
    [readOnly, rowCount, colCount, onActiveRowChange],
  )

  const stopEditing = useCallback(
    (move: 'down' | 'up' | 'next' | 'prev' | 'stay' = 'stay') => {
      setEditing(null)
      if (!clampedAnchor) return
      let nextRow = clampedAnchor.row
      let nextCol = clampedAnchor.col
      if (move === 'down') nextRow = Math.min(rowCount - 1, nextRow + 1)
      else if (move === 'up') nextRow = Math.max(0, nextRow - 1)
      else if (move === 'next') {
        nextCol += 1
        if (nextCol >= colCount) {
          nextCol = 0
          nextRow = Math.min(rowCount - 1, nextRow + 1)
        }
      } else if (move === 'prev') {
        nextCol -= 1
        if (nextCol < 0) {
          nextCol = colCount - 1
          nextRow = Math.max(0, nextRow - 1)
        }
      }
      selectCell(nextRow, nextCol, false)
      focusCellDom({ row: nextRow, col: nextCol })
    },
    [clampedAnchor, rowCount, colCount, selectCell, focusCellDom],
  )

  // End selection or fill drags cleanly anywhere in the window.
  useEffect(() => {
    const onPointerUp = () => {
      if (draggingFill.current && selection && fillPreview && !readOnly) {
        onFillRange?.(selection, fillPreview)
        setAnchor({ row: fillPreview.r1, col: fillPreview.c1 })
        setFocus({ row: fillPreview.r2, col: fillPreview.c2 })
      }
      if (draggingSelect.current) setIsDraggingRange(false)
      draggingSelect.current = false
      draggingFill.current = false
      setFillTargetRow(null)
    }
    window.addEventListener('pointerup', onPointerUp)
    return () => window.removeEventListener('pointerup', onPointerUp)
  }, [selection, fillPreview, readOnly, onFillRange])

  const onCellPointerDown = (row: number, col: number, e: React.PointerEvent<HTMLTableCellElement>) => {
    if (e.button !== 0) return
    const alreadyEditingThis = editing?.row === row && editing?.col === col
    if (alreadyEditingThis) return

    if (editing) setEditing(null)

    if (e.shiftKey && clampedAnchor) {
      e.preventDefault()
      selectCell(row, col, true)
      focusCellDom({ row, col })
      return
    }

    selectCell(row, col, false)

    // Let direct clicks on interactive controls (color input, checkbox, image picker button) act normally.
    if (isInteractiveControl(e.target)) return

    // In Select mode, clicking a cell focuses the <td> and begins drag-range selection immediately.
    draggingSelect.current = true
    setIsDraggingRange(true)
    e.currentTarget.focus({ preventScroll: true })
  }

  const onCellDoubleClick = (row: number, col: number, target: EventTarget | null) => {
    if (readOnly || isInteractiveControl(target)) return
    startEditing(row, col, null)
  }

  const onCellPointerEnter = (row: number, col: number) => {
    if (draggingFill.current) {
      setFillTargetRow(row)
      return
    }
    if (draggingSelect.current) {
      setFocus({ row, col })
    }
  }

  const startFillDrag = (e: React.PointerEvent) => {
    if (readOnly || !selection) return
    e.preventDefault()
    e.stopPropagation()
    setEditing(null)
    draggingFill.current = true
    setFillTargetRow(selection.r2)
  }

  const buildSelectionTsv = useCallback(() => {
    if (!selection) return ''
    const matrix: string[][] = []
    for (let r = selection.r1; r <= selection.r2; r++) {
      const rowValues: string[] = []
      for (let c = selection.c1; c <= selection.c2; c++) {
        rowValues.push(getCellText(r, c))
      }
      matrix.push(rowValues)
    }
    return serializeTsvClipboard(matrix)
  }, [selection, getCellText])

  const onCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (!selection) return
    const editingEl = isEditableInput(e.target) ? e.target : null
    if (editingEl && (editingEl.selectionStart ?? 0) !== (editingEl.selectionEnd ?? 0)) return
    if (editingEl && isSingleCellRange(selection)) return
    const tsv = buildSelectionTsv()
    e.preventDefault()
    e.clipboardData?.setData('text/plain', tsv)
  }

  const onCut = (e: ClipboardEvent<HTMLDivElement>) => {
    if (!selection || readOnly) return
    const editingEl = isEditableInput(e.target) ? e.target : null
    if (editingEl) return
    const tsv = buildSelectionTsv()
    e.preventDefault()
    e.clipboardData?.setData('text/plain', tsv)
    onClearRange?.(selection)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!clampedAnchor || !clampedFocus || !selection) return
    const editingEl = isEditableInput(e.target) ? e.target : null
    if (editingEl) return

    const mod = e.metaKey || e.ctrlKey

    // Ctrl/Cmd+A selects the entire grid
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setAnchor({ row: 0, col: 0 })
      setFocus({ row: Math.max(0, rowCount - 1), col: Math.max(0, colCount - 1) })
      return
    }

    // Fallback copy/cut via navigator.clipboard if native copy event doesn't fire
    if (mod && e.key.toLowerCase() === 'c') {
      const tsv = buildSelectionTsv()
      if (tsv) void navigator.clipboard?.writeText(tsv).catch(() => undefined)
      return
    }

    if (e.key === 'Escape') {
      if (!isSingleCellRange(selection)) {
        e.preventDefault()
        e.stopPropagation()
        setFocus(clampedAnchor)
      }
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      const delta = e.shiftKey ? -1 : 1
      let nextCol = clampedAnchor.col + delta
      let nextRow = clampedAnchor.row
      if (nextCol >= colCount) {
        nextCol = 0
        nextRow = Math.min(rowCount - 1, nextRow + 1)
      } else if (nextCol < 0) {
        nextCol = colCount - 1
        nextRow = Math.max(0, nextRow - 1)
      }
      selectCell(nextRow, nextCol, false)
      focusCellDom({ row: nextRow, col: nextCol })
      return
    }

    if ((e.key === 'Enter' || e.key === 'F2') && !e.nativeEvent.isComposing) {
      e.preventDefault()
      startEditing(clampedAnchor.row, clampedAnchor.col, null)
      return
    }

    if ((e.key === 'Backspace' || e.key === 'Delete') && !readOnly && onClearRange) {
      e.preventDefault()
      onClearRange(selection)
      return
    }

    const dir = isRtl ? -1 : 1
    let dRow = 0
    let dCol = 0
    if (e.key === 'ArrowDown') dRow = 1
    else if (e.key === 'ArrowUp') dRow = -1
    else if (e.key === 'ArrowRight') dCol = dir
    else if (e.key === 'ArrowLeft') dCol = -dir

    if (dRow !== 0 || dCol !== 0) {
      e.preventDefault()
      const base = e.shiftKey ? clampedFocus : clampedAnchor
      const nextRow = Math.max(0, Math.min(rowCount - 1, base.row + dRow))
      const nextCol = Math.max(0, Math.min(colCount - 1, base.col + dCol))
      selectCell(nextRow, nextCol, e.shiftKey)
      focusCellDom({ row: nextRow, col: nextCol })
      return
    }

    // Printable character typed directly on a selected cell -> enter Edit mode seeded with that key!
    if (!readOnly && !mod && !e.altKey && e.key.length === 1 && !e.nativeEvent.isComposing) {
      e.preventDefault()
      startEditing(clampedAnchor.row, clampedAnchor.col, e.key)
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (readOnly || !selection || !onPasteMatrix) return
    const text = e.clipboardData?.getData('text/plain') ?? ''
    if (!text) return
    const matrix = parseTsvClipboard(text)
    if (matrix.length === 0) return
    const isSingleValue = matrix.length === 1 && (matrix[0]?.length ?? 0) === 1
    const editingEl = isEditableInput(e.target) ? e.target : null
    // Inside an active text <input>, let native single-value paste insert at the caret.
    if (editingEl && isSingleValue && isSingleCellRange(selection)) return

    e.preventDefault()
    setEditing(null)

    // Pasting a single copied value onto a multi-cell selection fills the entire selected range (Excel/Sheets behavior).
    let effective = matrix
    if (isSingleValue && !isSingleCellRange(selection)) {
      const val = matrix[0]?.[0] ?? ''
      const rowsNeeded = selection.r2 - selection.r1 + 1
      const colsNeeded = selection.c2 - selection.c1 + 1
      effective = Array.from({ length: rowsNeeded }, () => Array.from({ length: colsNeeded }, () => val))
    }

    onPasteMatrix(selection.r1, selection.c1, effective)
    const endRow = selection.r1 + effective.length - 1
    const endCol = Math.min(colCount - 1, selection.c1 + (effective[0]?.length ?? 1) - 1)
    setAnchor({ row: selection.r1, col: selection.c1 })
    setFocus({ row: endRow, col: endCol })
    focusCellDom({ row: selection.r1, col: selection.c1 })
  }

  return {
    anchor: clampedAnchor,
    selection,
    editing,
    fillPreview,
    isDraggingRange,
    selectCell,
    startEditing,
    stopEditing,
    onCellPointerDown,
    onCellDoubleClick,
    onCellPointerEnter,
    startFillDrag,
    onKeyDown,
    onCopy,
    onCut,
    onPaste,
  }
}
