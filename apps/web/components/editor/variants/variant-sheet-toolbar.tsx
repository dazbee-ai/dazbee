'use client'

// Integrated top bar inside the Variant Sheet card: Studio add buttons + Studio Select for frame scope.
import type { Editor } from '@dazbee/editor'
import { type DesignVariants, type Frame, MAX_FEED_ROWS, MAX_FEED_VARIABLES } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AddVariable } from './add-variable.tsx'

const ALL_SIZES = '__all__'

export function VariantSheetToolbar({
  editor,
  dv,
  viewOnly,
  addVarOpen,
  onAddVarOpenChange,
  pageFrames,
  activeScopeFrameId,
  onAddVariable,
  onAddVariant,
  onSelectScope,
}: {
  editor: Editor
  dv: DesignVariants | undefined
  viewOnly: boolean
  addVarOpen: boolean
  onAddVarOpenChange: (open: boolean) => void
  pageFrames: readonly (readonly [string, Frame])[]
  activeScopeFrameId: string | null
  onAddVariable: (id: string) => void
  onAddVariant: () => void
  onSelectScope: (frameId: string | null) => void
}) {
  const v = useMessages().editor.variantsUi
  const scopeOptions = [
    { value: ALL_SIZES, label: v.allFramesDesign },
    ...pageFrames.map(([fId, frame]) => ({
      value: fId,
      label: frame.name,
      short: frame.name,
      hint: format(v.dimensions, { w: frame.width, h: frame.height }),
    })),
  ]

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-side px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {!viewOnly && (
          <>
            {(dv?.localVariables?.length ?? 0) < MAX_FEED_VARIABLES && (
              <AddVariable editor={editor} open={addVarOpen} onOpenChange={onAddVarOpenChange} onAdd={onAddVariable}>
                <Button size="sm">
                  <PlusIcon size={13} aria-hidden />
                  {v.variable}
                </Button>
              </AddVariable>
            )}
            <Button size="sm" disabled={(dv?.localRows?.length ?? 0) >= MAX_FEED_ROWS} onClick={onAddVariant}>
              <PlusIcon size={13} aria-hidden />
              {v.variant}
            </Button>
          </>
        )}
      </div>

      {pageFrames.length > 0 && (
        <div className="flex items-center gap-2">
          {activeScopeFrameId && <span className="text-tiny text-warning max-md:hidden">{v.scopeHint}</span>}
          <Select
            name="sheet-scope"
            testId="sheet-scope-trigger"
            label={v.scope}
            value={activeScopeFrameId ?? ALL_SIZES}
            options={scopeOptions}
            onChange={(next) => onSelectScope(next === ALL_SIZES ? null : next)}
            className={cn(
              'h-8 min-w-34 max-w-48 px-2.5 text-label font-medium',
              activeScopeFrameId
                ? 'border-warning/50 bg-warning/15 text-warning hover:border-warning/70'
                : 'bg-field text-text',
            )}
          />
        </div>
      )}
    </div>
  )
}
