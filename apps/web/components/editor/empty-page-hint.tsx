'use client'

import type { Editor } from '@dazbee/editor'

import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { StudioArt } from '@/components/ui/studio-art.tsx'
import { sizeText, STUDIO_FORMATS } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { Messages } from '@/lib/i18n/index.ts'

import { useShownFrames } from './editor-hooks.ts'
import { useViewOnly } from './view-only.tsx'

const QUICK_SIZES = STUDIO_FORMATS.filter(({ id }) => ['social', 'ad', 'story', 'video'].includes(id))

export function EmptyPageHint({ editor }: { editor: Editor }) {
  const t = useMessages()
  const frames = useShownFrames(editor)
  const viewOnly = useViewOnly()
  if (frames.length > 0) return null
  return <EmptyPage words={t.editor.frames} formats={t.home.studio.formats} editor={viewOnly ? null : editor} />
}

/** The stage still takes clicks and drags between the preset and custom-size buttons.
 * Adding a preset follows the same command path as the Frame panel. */
export function EmptyPage({
  words,
  formats,
  editor,
}: {
  words: Messages['editor']['frames']
  formats: Messages['home']['studio']['formats']
  editor: Pick<Editor, 'setTool' | 'addFrame'> | null
}) {
  return (
    <div
      data-testid="empty-page"
      className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center [container-type:size]"
    >
      {editor ? (
        <div className="frame-start flex max-w-full flex-col items-center gap-5 px-4 text-center">
          <h2 className="text-title font-semibold tracking-[-0.04em]">{words.emptyPage.title}</h2>
          <div className="frame-start-sizes grid grid-cols-4 gap-3">
            {QUICK_SIZES.map(({ id, width, height }) => (
              <button
                key={id}
                type="button"
                data-frame-preset={id}
                onClick={() => editor.addFrame({ width, height }, formats[id])}
                className={cn(
                  'pointer-events-auto flex w-30 cursor-pointer flex-col items-center gap-1 rounded-row border border-line-strong bg-card py-4 shadow-panel transition-colors hover:border-text hover:bg-hover',
                  FOCUS_RING,
                )}
              >
                <StudioArt kind={id} className="mb-1 size-14" />
                <span className="text-body font-semibold">{formats[id]}</span>
                <span className="font-mono text-caption text-muted" dir="ltr">
                  {sizeText(width, height)}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            data-opens="addFrame"
            onClick={() => editor.setTool('frame')}
            className={cn(buttonStyles({ variant: 'primary', size: 'lg' }), 'pointer-events-auto')}
          >
            {words.emptyPage.add}
          </button>
          <p className="text-body text-muted">{words.emptyPage.line}</p>
        </div>
      ) : (
        <EmptyState art="cards" title={words.noFrames} />
      )}
    </div>
  )
}
