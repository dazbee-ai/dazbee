'use client'

// The edit panel for the picked section: header "Section", summary card with title & frame count,
// and icon + shortcut action rows (Rename, Duplicate, Ungroup, Delete section and frames).
import type { Editor } from '@dazbee/editor'

import { SelectionPanel } from '@/components/editor/edit-panel/edit-panel.tsx'
import { PanelHeader } from '@/components/editor/edit-panel/tabs/panel-header.tsx'
import type { PanelLayout } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { selectionPanelShows, useEditState } from '@/components/editor/edit-store.ts'
import { runSectionAction, SECTION_ACTIONS, type SectionAction } from '@/components/editor/menus/section-actions.tsx'
import { INSPECTOR_SECTION } from '@/components/editor/styles.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { CopyIcon, FrameCornersIcon, type Icon, TextTIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

const LAYOUT: PanelLayout<'section-actions'> = {
  header: [],
  switcherTabs: [{ id: 'design', sections: [{ id: 'section-actions', controls: [] }] }],
}

const ACTION_ICONS: Record<SectionAction, Icon> = {
  rename: TextTIcon,
  duplicate: CopyIcon,
  ungroup: FrameCornersIcon,
  deleteWithFrames: TrashIcon,
}

const ACTION_KEYS: Partial<Record<SectionAction, string>> = {
  duplicate: keyOf('duplicate'),
  ungroup: keyOf('ungroup'),
}

const ORDERED_ACTIONS: readonly SectionAction[] = ['rename', 'duplicate', 'ungroup', 'deleteWithFrames'].filter((a) =>
  (SECTION_ACTIONS as readonly string[]).includes(a),
) as SectionAction[]

export function SectionPanel({ editor, sectionId }: { editor: Editor; sectionId: string }) {
  const { open } = useEditState()
  const { design } = useLiveDesign(editor)
  const s = useMessages().editor.sections
  const section = design.sections[sectionId]
  if (!section || !selectionPanelShows(open, true)) return null
  const frameTotal = Object.values(design.frames).filter(
    (f) => f.pageId === section.pageId && f.sectionId === sectionId,
  ).length
  return (
    <SelectionPanel
      editor={editor}
      layout={LAYOUT}
      named={{ 'data-section': sectionId }}
      header={<PanelHeader editor={editor} name={s.section} controls={[]} />}
      section={() => (
        <SectionButtons
          key={sectionId}
          editor={editor}
          sectionId={sectionId}
          title={section.title}
          frameTotal={frameTotal}
        />
      )}
    />
  )
}

function SectionButtons({
  editor,
  sectionId,
  title,
  frameTotal,
}: {
  editor: Editor
  sectionId: string
  title: string
  frameTotal: number
}) {
  const locale = useLocale()
  const s = useMessages().editor.sections
  const viewOnly = useViewOnly()
  const framesLabel = counted(locale, s.frameCount, frameTotal)

  return (
    <div className={INSPECTOR_SECTION} data-testid="section-actions">
      <div className="flex h-9 items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 text-small">
        <span className="min-w-0 flex-1 truncate font-medium text-text">{title}</span>
        <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{framesLabel}</span>
      </div>
      {!viewOnly && (
        <div className="flex flex-col gap-0.5">
          {ORDERED_ACTIONS.map((action) => {
            const Icon = ACTION_ICONS[action]
            const key = ACTION_KEYS[action]
            const danger = action === 'deleteWithFrames'
            return (
              <div key={action} className="flex flex-col">
                {danger && <div className="my-1.5 h-px bg-line" />}
                <button
                  type="button"
                  data-action={action}
                  onClick={(e) => runSectionAction(editor, sectionId, action, e.currentTarget)}
                  className={cn(
                    'flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-[0.5625rem] px-2.5 text-start text-small transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed',
                    FOCUS_RING,
                    danger ? 'text-danger' : 'text-text',
                  )}
                >
                  <Icon size={15} aria-hidden className={cn('shrink-0', !danger && 'text-muted')} />
                  <span className="min-w-0 flex-1 truncate">{s[action]}</span>
                  {key && <span className="shrink-0 font-mono text-micro text-muted">{key}</span>}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
