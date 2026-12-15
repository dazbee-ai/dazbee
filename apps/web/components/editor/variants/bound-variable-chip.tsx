'use client'

// FigCraft-style compact bound-variable chip with quiet per-frame override editing (Mock 05):
// - Blue-tinted when inheriting from Feed / Design; amber-tinted with 1-click reset when overridden on this frame
// - Interactive inline override controls for color (swatch picker), boolean (Show/Hide toggle), and text (inline input)
import { type ReactNode, useEffect, useRef, useState } from 'react'

import type { FeedVariableType } from '@dazbee/schema'

import {
  ArrowsClockwiseIcon,
  EyeIcon,
  ImageSquareIcon,
  PaletteIcon,
  PencilSimpleIcon,
  TextTIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function variableTypeIcon(type: FeedVariableType, size = 13): ReactNode {
  switch (type) {
    case 'text':
      return <TextTIcon size={size} aria-hidden />
    case 'image':
      return <ImageSquareIcon size={size} aria-hidden />
    case 'color':
      return <PaletteIcon size={size} aria-hidden />
    case 'boolean':
      return <EyeIcon size={size} aria-hidden />
  }
}

export function variableTypeLabel(type: FeedVariableType): string {
  switch (type) {
    case 'text':
      return 'Text'
    case 'image':
      return 'Image'
    case 'color':
      return 'Color'
    case 'boolean':
      return 'Toggle'
  }
}

/** Compact FigCraft-style bound variable pill with optional quiet Frame override controls & single-layer detach. */
export function BoundVariableChip({
  name,
  type,
  color,
  subtitle,
  boolValue,
  textValue,
  isFrameOverride = false,
  onOverrideColor,
  onOverrideBoolean,
  onOverrideText,
  onResetOverride,
  onUnbind,
  trailing,
}: {
  name: string
  type: FeedVariableType
  color?: string | undefined
  subtitle?: string | undefined
  boolValue?: boolean | undefined
  textValue?: string | undefined
  isFrameOverride?: boolean
  onOverrideColor?: ((hex: string) => void) | undefined
  onOverrideBoolean?: ((next: boolean) => void) | undefined
  onOverrideText?: ((next: string) => void) | undefined
  onResetOverride?: (() => void) | undefined
  onUnbind: () => void
  trailing?: ReactNode
}) {
  const v = useMessages().editor.variantsUi
  const [editingText, setEditingText] = useState(false)
  const showTextInput = type === 'text' && Boolean(onOverrideText) && (isFrameOverride || editingText)
  const safeHex = color && /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : '#3355FF'

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        data-testid="bound-variable-chip"
        className={cn(
          'flex min-h-9 min-w-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-label transition-colors duration-150',
          isFrameOverride ? 'border-warning/50 bg-warning/10 text-text' : 'border-accent/45 bg-accent/14 text-text',
        )}
      >
        {type === 'color' && onOverrideColor ? (
          <Tooltip label={format(v.editSizeValue, { name })}>
            <label
              className={cn(
                'relative size-5 shrink-0 cursor-pointer rounded-md border border-white/25 focus-within:ring-2 focus-within:ring-accent transition-transform active:scale-[0.95]',
                FOCUS_RING,
              )}
              style={{ backgroundColor: safeHex }}
            >
              <input
                type="color"
                name="override-color"
                aria-label={format(v.editSizeValue, { name })}
                value={safeHex}
                onChange={(e) =>
                  onOverrideColor(e.target.value.toUpperCase() + (color?.length === 9 ? color.slice(7) : 'FF'))
                }
                className="sr-only"
              />
            </label>
          </Tooltip>
        ) : color ? (
          <span className="size-5 shrink-0 rounded-md border border-white/15" style={{ backgroundColor: color }} />
        ) : (
          <span className={cn('shrink-0', isFrameOverride ? 'text-warning' : 'text-accent-text')}>
            {variableTypeIcon(type, 13)}
          </span>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-label leading-tight font-medium text-text" title={name}>
            {name}
          </span>
          {subtitle && (
            <span
              className={cn(
                'truncate font-mono text-micro leading-tight',
                isFrameOverride ? 'text-warning' : 'text-muted',
              )}
            >
              {subtitle}
            </span>
          )}
        </div>

        {type === 'boolean' && onOverrideBoolean && (
          <button
            type="button"
            role="switch"
            aria-checked={boolValue !== false}
            aria-label={format(v.editSizeValue, { name })}
            onClick={() => onOverrideBoolean(boolValue === false)}
            className={cn(
              'h-5 shrink-0 cursor-pointer rounded px-1.5 text-micro font-medium transition-colors active:scale-[0.97]',
              boolValue !== false
                ? 'bg-accent/25 text-text hover:bg-accent/35'
                : 'bg-field text-muted hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            {boolValue !== false ? v.showValue : v.hideValue}
          </button>
        )}

        {trailing}

        {type === 'text' && onOverrideText && !isFrameOverride && (
          <Tooltip label={format(v.editSizeValue, { name })}>
            <button
              type="button"
              aria-label={format(v.editSizeValue, { name })}
              aria-pressed={editingText}
              data-testid="edit-frame-override"
              onClick={() => setEditingText((was) => !was)}
              className={cn(
                'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-text active:scale-[0.97]',
                editingText && 'bg-accent/20 text-accent-text',
                FOCUS_RING,
              )}
            >
              <PencilSimpleIcon size={13} aria-hidden />
            </button>
          </Tooltip>
        )}

        {isFrameOverride && onResetOverride && (
          <Tooltip label={v.resetToDesignValue}>
            <button
              type="button"
              aria-label={v.resetToDesignValue}
              data-testid="reset-frame-override"
              onClick={onResetOverride}
              className={cn(
                'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-warning hover:bg-warning/20 active:scale-[0.97]',
                FOCUS_RING,
              )}
            >
              <ArrowsClockwiseIcon size={14} aria-hidden />
            </button>
          </Tooltip>
        )}
        <Tooltip label={format(v.unlink, { name })}>
          <button
            type="button"
            aria-label={format(v.unlink, { name })}
            data-testid="unbind-variable"
            onClick={onUnbind}
            className={cn(
              'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text active:scale-[0.97]',
              FOCUS_RING,
            )}
          >
            <XIcon size={14} aria-hidden />
          </button>
        </Tooltip>
      </div>

      {showTextInput && onOverrideText && (
        <TextFrameOverrideInput
          value={textValue ?? ''}
          isFrameOverride={isFrameOverride}
          autoFocus={editingText && !isFrameOverride}
          label={format(v.editSizeValue, { name })}
          onClose={() => setEditingText(false)}
          onCommit={(next) => {
            onOverrideText(next)
            setEditingText(false)
          }}
        />
      )}
    </div>
  )
}

function TextFrameOverrideInput({
  value,
  isFrameOverride,
  autoFocus,
  label,
  onClose,
  onCommit,
}: {
  value: string
  isFrameOverride: boolean
  autoFocus?: boolean
  label: string
  onClose: () => void
  onCommit: (next: string) => void
}) {
  const v = useMessages().editor.variantsUi
  const cancelling = useRef(false)
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const commit = () => {
    if (cancelling.current) {
      cancelling.current = false
      onClose()
      return
    }
    if (draft !== value) onCommit(draft)
    else onClose()
  }

  return (
    <input
      type="text"
      name="override-text"
      autoFocus={autoFocus}
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') {
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          cancelling.current = true
          setDraft(value)
          e.currentTarget.blur()
        }
      }}
      placeholder={v.editSize}
      className={cn(
        'h-7.5 w-full min-w-0 rounded-[0.375rem] border bg-field px-2 text-label text-text outline-none transition-colors placeholder:text-subtle',
        isFrameOverride
          ? 'border-warning/45 focus:border-warning'
          : 'border-transparent hover:border-line focus:border-accent',
      )}
    />
  )
}
