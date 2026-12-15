'use client'

// Spreadsheet text cell: lightweight display in Select mode (so click-and-drag, arrows, and
// Ctrl+C/V work cleanly), and instant inline <input> in Edit mode (double-click, Enter, F2, or typing).
import { useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/cn.ts'

export interface StudioCellState {
  isSelected: boolean
  isActive: boolean
  isEditing: boolean
  /** Populated when edit mode started by typing a character directly in Select mode. */
  initialEditValue: string | null
  startEditing: () => void
  stopEditing: (move?: 'down' | 'up' | 'next' | 'prev' | 'stay') => void
}

export function StudioTextCell({
  name,
  ariaLabel,
  value,
  placeholder,
  readOnly,
  cellState,
  onCommit,
  subtitle,
  subtitleClassName,
  textSize = 'label',
}: {
  name: string
  ariaLabel: string
  value: string
  placeholder: string
  readOnly: boolean
  cellState: StudioCellState
  onCommit: (next: string) => void
  subtitle?: string | null
  subtitleClassName?: string | undefined
  textSize?: 'label' | 'small'
}) {
  const sizeClass = textSize === 'small' ? 'text-small' : 'text-label'
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)
  const originalRef = useRef(value)
  const committedRef = useRef(false)
  const cancelledRef = useRef(false)
  const latestRef = useRef({ value, initialEditValue: cellState.initialEditValue, onCommit })
  latestRef.current = { value, initialEditValue: cellState.initialEditValue, onCommit }

  useEffect(() => {
    if (!cellState.isEditing) return
    const { value: current, initialEditValue, onCommit: commit } = latestRef.current
    originalRef.current = current
    committedRef.current = false
    cancelledRef.current = false
    const seeded = initialEditValue !== null ? initialEditValue : current
    setDraft(seeded)
    if (initialEditValue !== null && seeded !== current) {
      commit(seeded)
    }
    requestAnimationFrame(() => {
      const input = inputRef.current
      if (!input) return
      input.focus()
      const end = input.value.length
      input.setSelectionRange(end, end)
    })
  }, [cellState.isEditing])

  if (cellState.isEditing && !readOnly) {
    const finish = (move: 'down' | 'up' | 'next' | 'prev' | 'stay') => {
      if (committedRef.current || cancelledRef.current) return
      committedRef.current = true
      if (draft !== value) onCommit(draft)
      cellState.stopEditing(move)
    }

    return (
      <div className="flex flex-col leading-tight">
        <input
          ref={inputRef}
          type="text"
          name={name}
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={draft}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            const next = e.target.value
            setDraft(next)
            onCommit(next)
          }}
          onBlur={() => {
            if (!committedRef.current && !cancelledRef.current) {
              committedRef.current = true
              if (draft !== value) onCommit(draft)
              cellState.stopEditing('stay')
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancelledRef.current = true
              const original = originalRef.current
              setDraft(original)
              if (original !== value) onCommit(original)
              cellState.stopEditing('stay')
              return
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              finish(e.shiftKey ? 'up' : 'down')
              return
            }
            if (e.key === 'Tab') {
              e.preventDefault()
              e.stopPropagation()
              finish(e.shiftKey ? 'prev' : 'next')
            }
          }}
          className={cn('w-full min-w-0 rounded bg-field px-1.5 py-0.5 text-text outline-none', sizeClass)}
        />
        {subtitle && <span className={cn('max-w-44 truncate px-1.5 text-micro', subtitleClassName)}>{subtitle}</span>}
      </div>
    )
  }

  return (
    <div className="flex min-h-6 flex-col justify-center leading-tight">
      <span
        className={cn('block w-full min-w-0 truncate px-1.5 py-0.5', sizeClass, value ? 'text-text' : 'text-subtle')}
      >
        {value || placeholder}
      </span>
      {subtitle && <span className={cn('max-w-44 truncate px-1.5 text-micro', subtitleClassName)}>{subtitle}</span>}
    </div>
  )
}
