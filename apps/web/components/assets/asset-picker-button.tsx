'use client'

// Compact popover picker powered by the unified AssetBrowser: used by Replace Image, Image Fill,
// and Brand Kit Logo picker so every image picker shares the exact same scopes, search, upload,
// and stock experience.
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useState } from 'react'

import type { AssetSummary } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

import { AssetBrowser } from './asset-browser.tsx'
import type { AssetContext } from './asset-context.ts'

const PICKER_PANEL = cn(
  POPOVER,
  'flex max-h-[min(28rem,68dvh)] w-80 flex-col rounded-2xl border border-line-strong bg-bg p-3.5 shadow-none',
)

export function AssetPickerButton({
  context,
  title,
  testId,
  className,
  rasterOnly = false,
  showStock = true,
  side,
  children,
  onPick,
}: {
  context: AssetContext
  title: string
  testId: string
  className: string
  rasterOnly?: boolean
  showStock?: boolean
  side?: 'top' | 'right' | 'bottom' | 'left' | undefined
  children: ReactNode
  onPick: (asset: AssetSummary) => void
}) {
  const [open, setOpenNow] = useState(false)
  const focus = usePopoverFocus()
  const beside = useBesidePanel()
  const setOpen = (to: boolean) => {
    if (to) beside.measure(focus.button.current)
    setOpenNow(to)
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button ref={focus.button} type="button" aria-label={title} data-testid={testId} className={className}>
          {children}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side ?? beside.side}
          align="start"
          sideOffset={side ? 6 : beside.sideOffset}
          collisionPadding={12}
          aria-label={title}
          data-testid={`${testId}-picker`}
          {...focus.content}
          onKeyDown={(e) => e.stopPropagation()}
          className={PICKER_PANEL}
        >
          {focus.back}
          <ViewOnlyFieldset>
            <AssetBrowser
              mode="picker"
              context={context}
              title={title}
              rasterOnly={rasterOnly}
              showStock={showStock}
              onPick={(asset) => {
                setOpen(false)
                onPick(asset)
              }}
            />
          </ViewOnlyFieldset>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
