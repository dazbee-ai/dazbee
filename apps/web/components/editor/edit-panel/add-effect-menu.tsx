'use client'

// Studio "+" popover menu for Effects: lets the user pick which visual effect (Drop shadow, Inner
// shadow, Glow, Layer blur, Background blur) or text effect (3D, Curve, Bounce) to add instead of
// blindly inserting a drop shadow.
import * as Popover from '@radix-ui/react-popover'

import type { Effect } from '@dazbee/schema'

import {
  anyCurved,
  pickBounce,
  pickCurve,
  sharedBounce,
  sharedTurn,
} from '@/components/editor/edit-panel/text-tab/curves.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { CheckIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { pickExtrusion, sharedExtrusion } from './extrusion.ts'
import { kindOf, set, shared, type Target } from './target.ts'

const EFFECT_TYPES: readonly Effect['type'][] = ['dropShadow', 'innerShadow', 'glow', 'layerBlur', 'backgroundBlur']

const NEW_EFFECT: Record<Effect['type'], Effect> = {
  dropShadow: { type: 'dropShadow', x: 0, y: 8, blur: 24, spread: 0, color: '#0000004D' },
  innerShadow: { type: 'innerShadow', x: 0, y: 4, blur: 12, spread: 0, color: '#00000040' },
  glow: { type: 'glow', blur: 24, spread: 0, color: '#FF48B080' },
  layerBlur: { type: 'layerBlur', radius: 8 },
  backgroundBlur: { type: 'backgroundBlur', radius: 16 },
}

/** Header "+" trigger and Studio popover menu to pick which effect to add. */
export function AddEffectMenu({
  target,
  open,
  onOpenChange,
  onAdded,
}: {
  target: Target
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: (expandedId: string) => void
}) {
  const t = useMessages().editor
  const p = t.props
  const isText = kindOf(target) === 'text'
  const extrusionOn = isText && sharedExtrusion(target.props) !== null
  const curveOn = isText && (anyCurved(target.props) || sharedTurn(target.props, target.range) !== 0)
  const bounceOn = isText && sharedBounce(target.props).choice !== 'none'
  const lists = target.props.map((pr) => (pr.effects ?? []) as Effect[])
  const list = shared(lists)
  const label = format(p.add, { name: p.effects })

  const addVisual = (type: Effect['type']) => {
    const nextIndex = list === 'mixed' ? 0 : list.length
    set(target, (now) => ({
      effects: [...(list === 'mixed' ? [] : ((now.effects ?? []) as Effect[])), NEW_EFFECT[type]],
    }))
    onAdded(`effect-${nextIndex}`)
    onOpenChange(false)
  }

  const addTextEffect = (kind: 'extrusion' | 'curve' | 'bounce') => {
    if (kind === 'extrusion') {
      if (!extrusionOn) set(target, (now) => pickExtrusion(now, true))
      onAdded('extrusion')
    } else if (kind === 'curve') {
      if (!anyCurved(target.props)) set(target, (now) => pickCurve(now, 'arcUp'))
      onAdded('curve')
    } else {
      if (!bounceOn) set(target, (now) => pickBounce(now, 'wavy'))
      onAdded('bounce')
    }
    onOpenChange(false)
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip label={label}>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-testid="effects-open"
            aria-label={label}
            className={cn(ICON_BUTTON, 'active:scale-[0.97]', open && 'bg-hover text-text')}
          >
            <PlusIcon size={14} aria-hidden />
          </button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          data-testid="add-effect-menu"
          className={cn(
            POPOVER,
            'z-50 flex w-48 flex-col gap-0.5 rounded-xl border border-line-strong bg-bg p-1 text-text outline-none origin-[var(--radix-popover-content-transform-origin)]',
          )}
        >
          {EFFECT_TYPES.map((type) => (
            <EffectMenuItem key={type} label={p.effect[type]} onClick={() => addVisual(type)} />
          ))}

          {isText && (
            <>
              <div className="my-1 border-t border-line" />
              <span className="px-2 py-1 text-micro font-medium text-muted">{t.editPanel.textEffects}</span>
              <EffectMenuItem
                label={p.tiles.extrusion}
                active={extrusionOn}
                onClick={() => addTextEffect('extrusion')}
              />
              <EffectMenuItem label={p.curve} active={curveOn} onClick={() => addTextEffect('curve')} />
              <EffectMenuItem label={p.bounce} active={bounceOn} onClick={() => addTextEffect('bounce')} />
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function EffectMenuItem({ label, active = false, onClick }: { label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-7.5 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-start text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:scale-[0.98]',
        FOCUS_RING,
      )}
    >
      <span className="truncate">{label}</span>
      {active && <CheckIcon size={13} aria-hidden className="shrink-0 text-accent-text" />}
    </button>
  )
}
