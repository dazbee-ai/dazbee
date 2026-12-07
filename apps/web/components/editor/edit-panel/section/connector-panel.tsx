'use client'

// The edit panel for the picked connector: header "Connector", endpoints summary card ("Square › Story"),
// and a clean Delete row with icon and shortcut.
import type { Editor } from '@dazbee/editor'
import type { Design } from '@dazbee/schema'

import { SelectionPanel } from '@/components/editor/edit-panel/edit-panel.tsx'
import { PanelHeader } from '@/components/editor/edit-panel/tabs/panel-header.tsx'
import type { PanelLayout } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { selectionPanelShows, useEditState } from '@/components/editor/edit-store.ts'
import { INSPECTOR_SECTION } from '@/components/editor/styles.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { CaretRightIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { keyOf } from '@/lib/shortcut-keys.ts'

const LAYOUT: PanelLayout<'connector-actions'> = {
  header: [],
  switcherTabs: [{ id: 'design', sections: [{ id: 'connector-actions', controls: [] }] }],
}

function endName(design: Design, id: string) {
  if (Object.hasOwn(design.frames, id)) return design.frames[id]?.name
  return Object.hasOwn(design.sections, id) ? design.sections[id]?.title : undefined
}

export function ConnectorPanel({ editor, connectorId }: { editor: Editor; connectorId: string }) {
  const { open } = useEditState()
  const c = useMessages().editor.connectors
  const { design } = useLiveDesign(editor)
  const connector = Object.hasOwn(design.connectors, connectorId) ? design.connectors[connectorId] : undefined
  const from = connector && endName(design, connector.from)
  const to = connector && endName(design, connector.to)
  if (from === undefined || to === undefined || !selectionPanelShows(open, true)) return null
  return (
    <SelectionPanel
      editor={editor}
      layout={LAYOUT}
      named={{ 'data-connector': connectorId }}
      header={<PanelHeader editor={editor} name={c.connector} controls={[]} />}
      section={() => <ConnectorCard key={connectorId} editor={editor} connectorId={connectorId} from={from} to={to} />}
    />
  )
}

function ConnectorCard({
  editor,
  connectorId,
  from,
  to,
}: {
  editor: Editor
  connectorId: string
  from: string
  to: string
}) {
  const c = useMessages().editor.connectors
  const viewOnly = useViewOnly()
  const deleteKey = keyOf('delete')
  return (
    <div className={INSPECTOR_SECTION} data-testid="connector-actions">
      <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-bg px-3 text-small text-text">
        <span className="min-w-0 flex-1 truncate font-medium">{from}</span>
        <CaretRightIcon size={14} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />
        <span className="min-w-0 flex-1 truncate text-end font-medium">{to}</span>
      </div>
      {!viewOnly && (
        <button
          type="button"
          data-action="delete"
          onClick={() => editor.session.run('connector.delete', { connectorId })}
          className={cn(
            'flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-[0.5625rem] px-2.5 text-start text-small text-danger transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={15} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{c.delete}</span>
          {deleteKey && <span className="shrink-0 font-mono text-micro text-muted">{deleteKey}</span>}
        </button>
      )}
    </div>
  )
}
