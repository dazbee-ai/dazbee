'use client'
import * as Popover from '@radix-ui/react-popover'
import { type ReactElement, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import type { FeedVariableType } from '@dazbee/schema'

import { POPOVER } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function AddVariable({
  editor,
  children,
  open,
  onOpenChange,
  onAdd,
}: {
  editor: Editor
  children: ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd?: (id: string) => void
}) {
  const v = useMessages().editor.variantsUi
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  const [newVarName, setNewVarName] = useState('')
  const [newVarType, setNewVarType] = useState<FeedVariableType>('text')
  const handleAddVariable = () => {
    const name = newVarName.trim()
    if (!name) return
    const id = 'v_' + Math.random().toString(36).slice(2, 10)
    editor.session.run('variants.upsertLocalVariable', { id, name, type: newVarType })
    onAdd?.(id)
    onOpenChange(false)
    setNewVarName('')
    setNewVarType('text')
  }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={setContent}
          align="end"
          sideOffset={6}
          className={cn(POPOVER, 'z-50 flex w-56 flex-col gap-2 p-2.5 text-text')}
        >
          <span className="text-tiny font-semibold text-text">{v.addDesignVariable}</span>
          <input
            type="text"
            name="panel-new-variable-name"
            autoFocus
            value={newVarName}
            onChange={(e) => setNewVarName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleAddVariable()
            }}
            maxLength={80}
            aria-label={v.newName}
            placeholder={v.newName}
            className="h-8 rounded-md border border-line bg-field px-2 text-label text-text outline-none focus:border-accent"
          />
          <Select
            name="panel-new-variable-type"
            label={v.newType}
            value={newVarType}
            container={content}
            options={[
              { value: 'text', label: v.textType },
              { value: 'image', label: v.imageType },
              { value: 'color', label: v.colorType },
              { value: 'boolean', label: v.toggleType },
            ]}
            onChange={(next) => setNewVarType(next as FeedVariableType)}
            className="h-8 bg-field px-2.5 text-label"
          />
          <button
            type="button"
            disabled={!newVarName.trim()}
            onClick={handleAddVariable}
            className="h-8 cursor-pointer rounded-md bg-accent text-label font-semibold text-white disabled:opacity-40 hover:opacity-95 active:scale-[0.97]"
          >
            {v.addVariable}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
