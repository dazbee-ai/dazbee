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

/** The frame's Background section: single clean fill row, or stacked fills list when 2+ fills exist. */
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
  const bound = fills[boundFillIndex(fills)]
  const paint = (hex: string) => writeFills((now) => changeFill(now, boundFillIndex(now), paintColour(hex), NEW_FILL))
  const pickFill = (to: (now: Paint) => Paint) =>
    writeFills((now) => changeFill(now, showingFillIndex(now), to, NEW_FILL))
  const top = fills[showingFillIndex(fills)] ?? NEW_FILL
  return (
    <PanelPart
      id="frame-fills"
      title={t.editor.editPanel.background}
      action={
        <AddButton
          label={f.addFill}
          onClick={() =>
            writeFills((now) => [...now, now.length === 0 ? { type: 'solid', color: '#FFFFFFFF' } : FILL_ON_TOP])
          }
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
        paint={paint}
        picker={
          <PaintEditor paint={top} workspaceId={workspaceId} brandId={brandId} editor={editor} p={p} onSet={pickFill} />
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
