'use client'

// A picked connector's settings (`mood-connector-picked`): its colour, an arrowhead at the start and at
// the end, its label, and Delete.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { type BoardAction, CONNECTOR_INKS, type ConnectorPatch } from '@dazbee/editor/board'
import { type BoardConnector, MAX_CONNECTOR_LABEL } from '@dazbee/schema'

import { ArrowLeftIcon, ArrowRightIcon, PencilSimpleIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton, BarColours, BarDivider } from './settings-bar.tsx'

const POP =
  'pop-in z-40 w-64 rounded-[0.875rem] border border-line-strong bg-bg p-3 outline-none data-[state=closed]:hidden'

export function ConnectorSettings({
  connector,
  onChange,
  run,
}: {
  connector: BoardConnector
  onChange: (patch: ConnectorPatch) => void
  run: (action: BoardAction) => void
}) {
  const s = useMessages().board.settings
  const [labelOpen, setLabelOpen] = useState(false)
  const [coloursOpen, setColoursOpen] = useState(false)
  const [draft, setDraft] = useState(connector.label ?? '')
  const locked = connector.locked === true
  const start = connector.startArrow === true
  const end = connector.endArrow !== false
  /** Writes the label typed, a blank one clearing it, when it changed. */
  const save = () => {
    const label = draft.trim() || undefined
    if (label !== connector.label) onChange({ label })
  }
  return (
    <>
      <Popover.Root open={coloursOpen} onOpenChange={setColoursOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={locked}
            aria-label={connector.colour ? s.colours[connector.colour] : s.connectorColour}
            title={s.connectorColour}
            data-testid="connector-colour"
            className="mx-1 size-4.5 cursor-pointer rounded-full shadow-[0_0_0_2px_var(--color-bg),0_0_0_3.5px_var(--color-text)] disabled:cursor-default disabled:opacity-40"
            style={{ background: connector.colour ? CONNECTOR_INKS[connector.colour] : 'var(--stage-connector)' }}
          />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="bottom" align="start" sideOffset={8} className={`${POP} w-auto`}>
            <BarColours
              value={connector.colour}
              names={s.colours}
              inks={CONNECTOR_INKS}
              onPick={(colour) => {
                onChange({ colour })
                setColoursOpen(false)
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <BarDivider />
      <BarButton
        iconOnly
        icon={<ArrowLeftIcon size={14} aria-hidden />}
        label={s.startArrow}
        pressed={start}
        disabled={locked}
        testId="connector-start-arrow"
        onClick={() => onChange({ startArrow: !start })}
      />
      <BarButton
        iconOnly
        icon={<ArrowRightIcon size={14} aria-hidden />}
        label={s.endArrow}
        pressed={end}
        disabled={locked}
        testId="connector-end-arrow"
        onClick={() => onChange({ endArrow: !end })}
      />
      <BarDivider />
      <Popover.Root
        open={labelOpen}
        onOpenChange={(next) => {
          // Closing the field any way keeps what was typed in it.
          if (!next && labelOpen) save()
          setLabelOpen(next)
          setDraft(connector.label ?? '')
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={locked}
            data-testid="connector-label"
            className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full ps-2.5 pe-3 text-[0.78125rem] font-medium text-text disabled:cursor-default disabled:opacity-40"
          >
            <PencilSimpleIcon size={14} aria-hidden />
            <span className="max-w-32 truncate">{connector.label || s.connectorLabel}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="bottom" align="start" sideOffset={8} className={POP}>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                save()
                setLabelOpen(false)
              }}
            >
              <input
                autoFocus
                value={draft}
                maxLength={MAX_CONNECTOR_LABEL}
                placeholder={s.connectorLabelPlaceholder}
                aria-label={s.connectorLabel}
                name="connector-label"
                data-testid="connector-label-field"
                onChange={(event) => setDraft(event.target.value)}
                className="h-8 w-full rounded-[0.5rem] border border-line bg-surface px-2 text-small text-text outline-none focus:border-accent"
              />
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <BarDivider />
      <BarButton
        iconOnly
        icon={<TrashIcon size={14} aria-hidden />}
        label={s.delete}
        testId="connector-delete"
        onClick={() => run('delete')}
      />
    </>
  )
}
