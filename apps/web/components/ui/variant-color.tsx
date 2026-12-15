'use client'

import { useState } from 'react'

import { useMessages } from '@/lib/i18n/client.tsx'
import { parseVariantColor } from '@/lib/variant-color.ts'

export function VariantColor({
  name,
  label,
  value,
  disabled,
  onDraftChange,
  onChange,
}: {
  name: string
  label: string
  value: unknown
  disabled: boolean
  onDraftChange?: (state: 'valid' | 'invalid' | null) => void
  onChange: (value: string | null) => void
}) {
  const v = useMessages().editor.variantsUi
  const [draft, setDraft] = useState<string | null>(null)
  const color = typeof value === 'string' ? parseVariantColor(value) : null
  function edit(next: string | null) {
    setDraft(next)
    if (!onDraftChange) return
    const parsed = next === null ? null : parseVariantColor(next)
    if (next?.trim() && !parsed) onDraftChange('invalid')
    else onDraftChange(next !== null && parsed !== color ? 'valid' : null)
  }
  const invalid = !!draft?.trim() && !parseVariantColor(draft)
  const display = color?.endsWith('FF') ? color.slice(0, 7) : color
  return (
    <div className="flex items-center gap-2">
      <label
        className="relative size-5 shrink-0 overflow-hidden rounded-md border border-line-strong bg-field focus-within:ring-2 focus-within:ring-accent"
        style={{ backgroundColor: color ?? undefined }}
      >
        {!color && <span className="absolute inset-x-0 top-1/2 h-px -rotate-45 bg-subtle" />}
        <input
          type="color"
          name={`cell-color-${name}`}
          aria-label={label}
          disabled={disabled}
          value={color?.slice(0, 7) ?? '#3355FF'}
          onChange={(event) => {
            edit(null)
            onChange(event.target.value.toUpperCase() + (color?.slice(7) ?? 'FF'))
          }}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
      <input
        type="text"
        name={`cell-hex-${name}`}
        aria-label={`${label} hex`}
        disabled={disabled}
        value={draft ?? display ?? ''}
        placeholder="#RRGGBB"
        aria-invalid={invalid}
        title={invalid ? v.invalidHex : undefined}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            edit(null)
          }
          if (event.key === 'Enter' && !invalid) event.currentTarget.blur()
        }}
        onBlur={() => {
          if (draft !== null && !invalid) {
            const next = parseVariantColor(draft)
            if (next !== color) onChange(next)
          }
          edit(null)
        }}
        className="w-full min-w-0 rounded bg-transparent px-1 py-1 font-mono text-label text-text outline-none placeholder:text-subtle focus:bg-field aria-invalid:text-danger"
      />
    </div>
  )
}
