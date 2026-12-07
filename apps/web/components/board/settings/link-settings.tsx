'use client'

// A picked link card's settings: Open link in a new tab, Copy link, Read the page again, lock and Delete.
import type { BoardAction } from '@dazbee/editor/board'
import type { BoardNote } from '@dazbee/schema'

import { ArrowsClockwiseIcon, CopyIcon, LockSimpleIcon, OpenLinkIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton, BarDivider } from './settings-bar.tsx'

export function LinkSettings({
  card,
  run,
  onReread,
}: {
  card: BoardNote
  run: (action: BoardAction) => void
  onReread: () => void
}) {
  const s = useMessages().board.settings
  const locked = card.locked === true
  const url = card.url ?? ''
  return (
    <>
      <BarButton
        icon={<OpenLinkIcon size={14} aria-hidden />}
        label={s.openLink}
        testId="link-open"
        disabled={!/^https?:\/\//i.test(url)}
        onClick={() => {
          if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
        }}
      />
      <BarButton
        iconOnly
        icon={<CopyIcon size={14} aria-hidden />}
        label={s.copyLink}
        testId="link-copy"
        onClick={() => void navigator.clipboard?.writeText(url).catch(() => undefined)}
      />
      <BarButton
        iconOnly
        icon={<ArrowsClockwiseIcon size={14} aria-hidden />}
        label={s.readAgain}
        testId="link-read-again"
        disabled={locked}
        onClick={onReread}
      />
      <BarDivider />
      <BarButton
        iconOnly
        icon={<LockSimpleIcon size={14} aria-hidden />}
        label={locked ? s.unlock : s.lock}
        pressed={locked}
        testId="link-lock"
        onClick={() => run('lock')}
      />
      <BarButton
        iconOnly
        icon={<TrashIcon size={14} aria-hidden />}
        label={s.delete}
        testId="link-delete"
        onClick={() => run('delete')}
      />
    </>
  )
}
