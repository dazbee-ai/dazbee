'use client'

// Empty Board canvas state: clean illustration + quick canvas actions beside the right-docked Chat panel.
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { SparksIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function BoardEmptyPage({
  canEdit,
  projectHasBrief = false,
  sending = false,
  onIdeas,
  onPicture,
  onNote,
}: {
  canEdit: boolean
  projectHasBrief?: boolean | undefined
  sending?: boolean | undefined
  onIdeas: () => void
  onPicture: () => void
  onNote: () => void
}) {
  const b = useMessages().board
  return (
    <div
      data-testid="board-empty-page"
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 pb-24"
    >
      <EmptyState
        art="board"
        title={b.empty.title}
        line={canEdit ? b.empty.line : b.empty.reviewerLine}
        action={
          canEdit && (
            <Button
              variant="primary"
              disabled={sending}
              className="pointer-events-auto"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onIdeas}
            >
              <SparksIcon size={14} aria-hidden />
              <span>{projectHasBrief ? b.chat.ideasFromBrief : b.chat.getSixIdeas}</span>
            </Button>
          )
        }
        secondary={
          canEdit && (
            <div className="pointer-events-auto flex items-center gap-2" onPointerDown={(e) => e.stopPropagation()}>
              <Button className="bg-card" onClick={onPicture}>
                {b.tools.picture}
              </Button>
              <Button className="bg-card" onClick={onNote}>
                {b.tools.note}
              </Button>
            </div>
          )
        }
      />
    </div>
  )
}
