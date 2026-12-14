'use client'

// The picked frame's Background section: top fill colour/gradient picker, plus a '+' header button
// to stack extra fills (the multi-fill list appears once there are 2+ fills, avoiding duplication).
import { boundFillIndex, changeFill, type Paint, paintColour, showingFillIndex } from '@dazbee/schema'

import { ColourChoices, FILL_ON_TOP, NEW_FILL } from '@/components/editor/edit-panel/colour-panel.tsx'
import { PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import { PaintEditor, PaintRow } from '@/components/editor/paint/paint-stack.tsx'
import { AddButton, ReorderList } from '@/components/editor/reorder-list.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { FrameSectionProps } from './types.ts'

const WHITE_FILL: Paint = { type: 'solid', color: '#FFFFFFFF' }

/** The frame's Background section: transparent checker state when empty, single clean fill row with clear, or stacked fills list when 2+ fills exist. */
export function BackgroundSection({ editor, design, frameId, workspaceId, brandId }: FrameSectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const b = t.editor.bar
  const f = t.editor.frames
  const fills = design.frames[frameId]?.fills ?? []
  const writeFills = (to: (now: Paint[]) => Paint[]) => {
    const now = editor.design().frames[frameId]
    if (now) editor.session.run('frame.update', { frameId, fills: to(now.fills) })
  }
  const editableIndex = (now: Paint[]) => (showingFillIndex(now) >= 0 ? showingFillIndex(now) : now.length - 1)
  const bound = fills[boundFillIndex(fills)] ?? fills[editableIndex(fills)]
  const paint = (hex: string) => writeFills((now) => changeFill(now, boundFillIndex(now), paintColour(hex), WHITE_FILL))
  const pickFill = (to: (now: Paint) => Paint) =>
    writeFills((now) => changeFill(now, editableIndex(now), to, WHITE_FILL))
  const top = fills.length > 0 ? (fills[editableIndex(fills)] ?? NEW_FILL) : null
  const pickerPaint = top ?? WHITE_FILL
  const hidden = top?.visible === false
  const toggleVisible = () =>
    pickFill((now) => {
      if (now.visible !== false) return { ...now, visible: false }
      const shownPaint: Paint = { ...now }
      delete shownPaint.visible
      return shownPaint
    })
  return (
    <PanelPart
      id="frame-fills"
      title={t.editor.editPanel.background}
      action={
        <AddButton
          label={f.addFill}
          onClick={() => writeFills((now) => [...now, now.length === 0 ? WHITE_FILL : FILL_ON_TOP])}
        />
      }
    >
      <ColourChoices
        editor={editor}
        workspaceId={workspaceId}
        brandId={brandId}
        p={p}
        b={b}
        current={bound?.type === 'solid' ? bound.color : undefined}
        activePaint={top}
        emptyLabel={f.transparent}
        hidden={hidden}
        onToggleVisible={fills.length === 1 ? toggleVisible : undefined}
        visibleLabel={format(hidden ? p.showPaint : p.hidePaint, { name: f.fill })}
        onClear={fills.length === 1 ? () => writeFills(() => []) : undefined}
        clearLabel={f.clearFill}
        paint={paint}
        onPaintSet={fills.length > 0 ? pickFill : undefined}
        picker={
          <PaintEditor
            paint={pickerPaint}
            workspaceId={workspaceId}
            brandId={brandId}
            editor={editor}
            p={p}
            onSet={pickFill}
          />
        }
      />
      {fills.length > 1 && (
        <ReorderList
          items={fills}
          field="fills"
          topFirst
          removeLabel={(n) => format(p.remove, { name: f.fill, n })}
          onWrite={writeFills}
          render={(item, n, change) => (
            <PaintRow
              paint={item}
              name={format(f.fillName, { n })}
              workspaceId={workspaceId}
              brandId={brandId}
              editor={editor}
              p={p}
              onSet={change}
            />
          )}
        />
      )}
    </PanelPart>
  )
}
