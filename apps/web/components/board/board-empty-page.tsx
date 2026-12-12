import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function BoardEmptyPage({
  canEdit,
  onPicture,
  onNote,
}: {
  canEdit: boolean
  onPicture: () => void
  onNote: () => void
}) {
  const b = useMessages().board
  return (
    <div
      role="status"
      data-testid="board-empty-page"
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 pb-28"
    >
      <EmptyState
        art="board"
        title={b.empty.title}
        line={canEdit ? b.empty.line : b.empty.reviewerLine}
        action={
          canEdit && (
            <Button
              variant="primary"
              className="pointer-events-auto"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onPicture}
            >
              {b.tools.picture}
            </Button>
          )
        }
        secondary={
          canEdit && (
            <Button className="pointer-events-auto bg-card" onPointerDown={(e) => e.stopPropagation()} onClick={onNote}>
              {b.tools.note}
            </Button>
          )
        }
      />
    </div>
  )
}
