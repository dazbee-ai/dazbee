'use client'

// FigCraft-style inline variable binding controls for the unified Design inspector:
// - VariableBindButton: opens a searchable popover listing matching Feed/local variables (+ Brand Kit tokens)
// - BoundVariableChip: compact blue-tinted token chip with optional amber Frame override state & single-layer × detach
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  type BindableProperty,
  brandRef,
  type Design,
  type FeedVariableType,
  type FrameBindableProperty,
  inBrandRoleOrder,
  isBrandRef,
  mergedVariantRows,
  mergedVariantVariables,
  normalizeColorCell,
  resolveVariantVariables,
  type VariableRef,
  variantVariableIdOf,
  varRef,
} from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { CheckIcon, MagnifyingGlassIcon, VariableIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useFeedDetail } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BoundVariableChip, variableTypeIcon, variableTypeLabel } from './bound-variable-chip.tsx'
import { useVariantsUi } from './variants-store.ts'

export { BoundVariableChip, variableTypeIcon, variableTypeLabel }

/** Resolves the display label, colour swatch, and provenance of a bound VariableRef. */
export function useBoundVariableInfo({
  workspaceId,
  brandId,
  design,
  ref,
  frameId,
}: {
  workspaceId: string
  brandId: string
  design: Design
  ref: VariableRef | undefined
  frameId?: string | undefined
}) {
  const { activeVariantId } = useVariantsUi()
  const dv = design.meta.variants
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const kit = useBrandKit(workspaceId, brandId)
  const roles = useMessages().editor.brandKit.brandRoles

  return useMemo(() => {
    if (!ref) return null
    if (isBrandRef(ref)) {
      const token = ref.slice('brand:'.length)
      const color = kit?.colors.find((c) => c.token === token)
      if (color) {
        return {
          name: kitEntryName(roles, 'color', color),
          color: color.value,
          type: 'color' as FeedVariableType,
          isFrameOverride: false,
          variableId: undefined,
          variantId: undefined,
          resolvedValue: color.value,
        }
      }
      if (token === 'logo') {
        return {
          name: 'Brand Logo',
          color: undefined,
          type: 'image' as FeedVariableType,
          isFrameOverride: false,
          variableId: undefined,
          variantId: undefined,
          resolvedValue: kit?.logoAssetId ?? undefined,
        }
      }
      return {
        name: token,
        color: undefined,
        type: 'text' as FeedVariableType,
        isFrameOverride: false,
        variableId: undefined,
        variantId: undefined,
        resolvedValue: undefined,
      }
    }

    const variableId = variantVariableIdOf(ref)
    if (!variableId) return null
    const allVars = mergedVariantVariables(feed?.variables, dv)
    const variable = allVars.find((v) => v.id === variableId)
    const allRows = mergedVariantRows(feed?.rows, dv)
    const variantId =
      activeVariantId && allRows.some((r) => r.id === activeVariantId) ? activeVariantId : allRows[0]?.id
    const resolved = resolveVariantVariables({
      feedVariables: feed?.variables,
      feedRows: feed?.rows,
      designVariants: dv,
      variantId,
      frameId,
    })
    const cell = resolved.cells[variableId]
    return {
      name: variable?.name ?? variableId,
      color: variable?.type === 'color' && typeof cell === 'string' ? cell : undefined,
      type: (variable?.type ?? 'text') as FeedVariableType,
      isFrameOverride: resolved.provenance[variableId] === 'frame',
      variableId,
      variantId,
      resolvedValue: cell,
    }
  }, [ref, kit, roles, feed, dv, activeVariantId, frameId])
}

/** Inline variable picker button + popover for a layer or frame property inside the Design inspector. */
export function VariableBindButton({
  design,
  workspaceId,
  brandId,
  type,
  currentRef,
  onSelect,
  label = 'Bind variable',
  icon,
}: {
  design: Design
  workspaceId: string
  brandId: string
  type: FeedVariableType
  currentRef: VariableRef | undefined
  onSelect: (ref: VariableRef, currentValue: string | boolean | undefined) => void
  label?: string
  icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const { activeVariantId } = useVariantsUi()
  const dv = design.meta.variants
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const kit = useBrandKit(workspaceId, brandId)
  const messages = useMessages()
  const roles = messages.editor.brandKit.brandRoles
  const v = messages.editor.variantsUi

  const { feedVars, kitItems, resolvedCells } = useMemo(() => {
    const allVars = mergedVariantVariables(feed?.variables, dv)
    const matchingVars = allVars.filter((v) => v.type === type)
    const allRows = mergedVariantRows(feed?.rows, dv)
    const variantId =
      activeVariantId && allRows.some((r) => r.id === activeVariantId) ? activeVariantId : allRows[0]?.id
    const resolved = resolveVariantVariables({
      feedVariables: feed?.variables,
      feedRows: feed?.rows,
      designVariants: dv,
      variantId,
    })

    const q = query.trim().toLowerCase()
    const filteredFeed = q ? matchingVars.filter((v) => v.name.toLowerCase().includes(q)) : matchingVars

    const brandItems: { ref: VariableRef; name: string; value: string }[] = []
    if (type === 'color' && kit) {
      for (const entry of inBrandRoleOrder('color', kit.colors)) {
        const name = kitEntryName(roles, 'color', entry)
        if (q && !name.toLowerCase().includes(q)) continue
        brandItems.push({
          ref: brandRef(entry.token),
          name,
          value: entry.value,
        })
      }
    } else if (type === 'image' && kit?.logoAssetId) {
      if (!q || 'logo'.includes(q)) {
        brandItems.push({
          ref: brandRef('logo'),
          name: 'Brand Logo',
          value: kit.logoAssetId,
        })
      }
    }
    return { feedVars: filteredFeed, kitItems: brandItems, resolvedCells: resolved.cells }
  }, [feed, dv, type, activeVariantId, query, kit, roles])

  const hasAny = feedVars.length > 0 || kitItems.length > 0 || query.length > 0
  if (!hasAny && !currentRef) return null

  const active = currentRef !== undefined

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <Tooltip label={label}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={label}
            data-testid={`bind-${type}-trigger`}
            className={cn(
              ICON_BUTTON,
              'active:scale-[0.97]',
              active ? 'text-accent hover:text-accent-text' : 'text-muted hover:text-text',
            )}
          >
            {icon ?? <VariableIcon size={16} aria-hidden />}
          </button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          side="left"
          align="start"
          sideOffset={8}
          className={cn(
            POPOVER,
            'z-50 flex w-60 flex-col gap-2 p-2.5 text-text outline-none origin-[var(--radix-popover-content-transform-origin)]',
          )}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setOpen(false)
            }
          }}
        >
          <div className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-field px-2 focus-within:border-accent">
            <MagnifyingGlassIcon size={13} className="shrink-0 text-muted" aria-hidden />
            <input
              type="text"
              name="variable-search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={v.searchVariables}
              aria-label={v.searchVariables}
              className="w-full min-w-0 bg-transparent text-label text-text outline-none placeholder:text-subtle"
            />
          </div>

          <div ref={overlayScroll} className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {feedVars.length > 0 && (
              <div className="flex flex-col gap-0.5">
                {feedVars.map((variable) => {
                  const ref = varRef(variable.id)
                  const selected = currentRef === ref
                  const cell = resolvedCells[variable.id]
                  const value =
                    variable.type === 'color' && typeof cell === 'string'
                      ? normalizeColorCell(cell)
                      : (cell ?? undefined)
                  return (
                    <VariableOptionRow
                      key={variable.id}
                      name={variable.name}
                      type={variable.type}
                      local={!!dv?.feedId && !!dv.localVariables?.some((col) => col.id === variable.id)}
                      selected={selected}
                      onPick={() => {
                        onSelect(ref, value)
                        setOpen(false)
                      }}
                    />
                  )
                })}
              </div>
            )}

            {kitItems.length > 0 && (
              <div className="flex flex-col gap-0.5">
                {feedVars.length > 0 && (
                  <span className="px-1.5 py-0.5 text-micro font-semibold tracking-wider text-muted">
                    {v.brandKitHeading}
                  </span>
                )}
                {kitItems.map((item) => (
                  <VariableOptionRow
                    key={item.ref}
                    name={item.name}
                    type={type}
                    selected={currentRef === item.ref}
                    onPick={() => {
                      onSelect(item.ref, item.value)
                      setOpen(false)
                    }}
                  />
                ))}
              </div>
            )}

            {feedVars.length === 0 && kitItems.length === 0 && (
              <p className="px-2 py-3 text-center text-tiny text-muted">
                {format(v.noMatchingVariables, { type: variableTypeLabel(type).toLowerCase() })}
              </p>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Runs `node.bind` for the given layer ids & property. */
export function runNodeBind(
  editor: Editor,
  ids: readonly string[],
  property: BindableProperty,
  ref: VariableRef | null,
  value?: string | boolean,
) {
  if (ids.length === 0) return
  editor.session.run('node.bind', {
    ids: [...ids],
    property,
    ref,
    ...(value !== undefined ? { value } : {}),
  })
}

/** Runs `frame.bind` for a frame background property. */
export function runFrameBind(
  editor: Editor,
  frameId: string,
  property: FrameBindableProperty,
  ref: VariableRef | null,
  value?: string,
) {
  editor.session.run('frame.bind', {
    frameId,
    property,
    ref,
    ...(value !== undefined ? { value } : {}),
  })
}

function VariableOptionRow({
  local,
  name,
  type,
  selected,
  onPick,
}: {
  local?: boolean
  name: string
  type: FeedVariableType
  selected: boolean
  onPick: () => void
}) {
  const v = useMessages().editor.variantsUi
  const label = local ? `${name} · ${v.localOnly}` : name
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      className={cn(
        'flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-start text-label transition-colors duration-150',
        selected ? 'bg-accent/18 text-text' : 'text-text hover:bg-hover',
        FOCUS_RING,
      )}
    >
      <span className="shrink-0 text-muted">{variableTypeIcon(type, 13)}</span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {selected && <CheckIcon size={13} className="shrink-0 text-accent-text" aria-hidden />}
    </button>
  )
}
