'use client'

// The Home brief (`mocks/02-home`): the heading naming the brand, and the prompt box drawn as a picked
// frame, holding the words, what is attached, and the toolbar: attach, the project the takes land in,
// the round's size and the Brand kit; then Fast or Precise, the ⓘ that explains them, and send.
// Sending opens the project's board (or makes a draft board), starts the round on it and lands there.
import { useRouter } from 'next/navigation'
import { type FormEvent, type ReactNode, useRef, useState } from 'react'

import { AiJobRefused, type AiMode, OpenedBoard, type ProjectSummary, type StoredBrandKit } from '@dazbee/schema'

import { SpaceMark } from '@/components/library/canvas-rulers.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { Chip } from '@/components/ui/chip.tsx'
import { ArrowUpIcon, CircleNotchIcon, InfoIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { SegmentedControl } from '@/components/ui/radio-group.tsx'
import { RoundSizePopover, useRoundSize } from '@/components/ui/round-size-popover.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { designName, refusalKey, refusedWords } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

import { HomeAttachments, useHomeUploads } from './home-attachments.tsx'
import { HomeFormatStrip } from './home-format-strip.tsx'
import { HomeKitPopover, useHomeKitState } from './home-kit-popover.tsx'
import { HomeAttachMenu, type HomeReferenceDesign, HomeTargetMenu } from './home-prompt-pickers.tsx'

export type { HomeReferenceDesign }

const MODES = ['fast', 'precise'] as const

export function PromptFrame({
  workspaceId,
  brandId,
  brandName,
  projects,
  kit,
  references,
  selectedProjectId,
  onSelectProject,
  onRequestNewProject,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  projects: ProjectSummary[]
  kit: StoredBrandKit | null
  references: HomeReferenceDesign[]
  selectedProjectId: string | null
  onSelectProject: (projectId: string | null) => void
  onRequestNewProject: () => void
}) {
  const t = useMessages()
  const s = t.home.studio
  const router = useRouter()
  const kitState = useHomeKitState(workspaceId, brandId, kit)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const uploads = useHomeUploads(workspaceId, brandId)

  const [words, setWords] = useState('')
  const roundSize = useRoundSize()
  const [mode, setMode] = useState<AiMode>('fast')
  const [modeHelpOpen, setModeHelpOpen] = useState(false)
  const [reference, setReference] = useState<HomeReferenceDesign | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const activeProject = projects.find((item) => item.id === selectedProjectId) ?? null

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    const trimmed = words.trim()
    if (!trimmed) {
      setErrorText(refusedWords('noWords', t))
      return
    }
    if (submitting) return
    setSubmitting(true)
    setErrorText(null)
    try {
      const boardRes = activeProject
        ? await fetch(projectPath(workspaceId, brandId, activeProject.id, 'board'))
        : await fetch(brandPath(workspaceId, brandId, 'boards'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: designName(trimmed) || t.library.untitled, projectId: null }),
          })
      const board = OpenedBoard.parse(await readJson(boardRes))

      const sectionId = crypto.randomUUID()
      const takeIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]

      const jobRes = await fetch(boardPath(workspaceId, brandId, board.id, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'round',
          sectionId,
          takeIds,
          words: trimmed,
          pictures: uploads.pictureIds,
          size: roundSize.size,
          mode,
          kit: kitState.picks,
          ...(reference ? { reference: { designId: reference.id } } : {}),
        }),
      })

      if (!jobRes.ok) {
        const body: unknown = await jobRes.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setErrorText(refusedWords(refusalKey(refusal), t))
        setSubmitting(false)
        return
      }

      aiJobStarted()
      router.push(`${boardPath(workspaceId, brandId, board.id)}?section=${encodeURIComponent(sectionId)}&from=home`)
    } catch {
      setErrorText(refusedWords('notStarted', t))
      setSubmitting(false)
    }
  }

  const [titleBefore, titleAfter = ''] = s.titleTemplate.split('{brand}')
  const lands = activeProject ? s.mode.landsBoard : s.mode.landsDraft

  return (
    <section aria-labelledby="studio-home-title" className="relative z-10 flex flex-col items-center">
      <h1
        id="studio-home-title"
        className="w-full pb-6 text-center font-display text-[clamp(1.25rem,4.95cqw,3.25rem)] font-semibold text-balance [overflow-wrap:anywhere] lg:pb-2"
      >
        {titleBefore}
        <span className="relative isolate ms-[0.18em] me-[0.18em] inline-block max-w-[85%] px-[0.16em]">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-[5%] -top-[12%] -z-10 h-[130%] w-[110%] text-[var(--accent)]"
            viewBox="0 0 440 90"
            preserveAspectRatio="none"
            fill="currentColor"
          >
            <path opacity=".16" d="M9 43Q155 24 420 26L413 34L433 35L425 62Q197 59 15 79L22 68L5 69Z" />
            <path
              d="M318 7C200 5 4 2 4 48C4 94 431 99 436 46C441 5 353 5 272 10"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <bdi className="text-[var(--studio-highlight)]">{brandName}</bdi>
        </span>
        {titleAfter}
      </h1>

      <SpaceMark label="44" className="hidden h-11 lg:block" />

      <div className="relative mx-auto w-full max-w-[56rem]">
        <form
          id="studio-prompt-frame"
          onSubmit={(event) => void handleSubmit(event)}
          className="brief-sheet relative flex min-h-52 flex-col gap-4 border bg-prompt-bg px-5 pt-5 pb-4 md:px-6 md:pt-6"
        >
          <span aria-hidden className="brief-corners">
            <i />
            <i />
            <i />
            <i />
          </span>

          <HomeAttachments
            workspaceId={workspaceId}
            brandId={brandId}
            reference={reference}
            onRemoveReference={() => setReference(null)}
            uploads={uploads.uploads}
            onRemoveUpload={uploads.remove}
          />

          <label htmlFor="studio-prompt-words" className="sr-only">
            {s.placeholder}
          </label>
          <textarea
            id="studio-prompt-words"
            name="prompt"
            rows={2}
            maxLength={4000}
            value={words}
            onChange={(event) => {
              setWords(event.target.value)
              if (errorText) setErrorText(null)
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void handleSubmit()
              }
            }}
            placeholder={s.placeholder}
            data-testid="studio-prompt-input"
            className="min-h-20 flex-1 resize-none bg-transparent text-lead leading-normal text-text placeholder:text-muted focus:outline-none"
          />

          <input
            ref={fileInputRef}
            id="studio-prompt-files"
            name="studio-prompt-files"
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            onChange={(event) => {
              uploads.add(event.target.files)
              event.target.value = ''
            }}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <HomeAttachMenu
              workspaceId={workspaceId}
              brandId={brandId}
              references={references}
              onUploadClick={() => fileInputRef.current?.click()}
              onPickReference={setReference}
            />
            <HomeTargetMenu
              brandName={brandName}
              projects={projects}
              selectedProjectId={activeProject?.id ?? null}
              onSelectProject={onSelectProject}
              onRequestNewProject={onRequestNewProject}
            />
            <RoundSizePopover {...roundSize} />
            <HomeKitPopover workspaceId={workspaceId} brandId={brandId} brandName={brandName} state={kitState} />

            <div className="ms-auto flex shrink-0 items-center gap-2">
              <div className="flex shrink-0 items-center gap-0.5">
                <SegmentedControl
                  look="ink"
                  label={s.mode.label}
                  options={MODES}
                  labels={{ fast: s.mode.fast, precise: s.mode.precise }}
                  value={mode}
                  onPick={setMode}
                  testId="studio-mode"
                  className="border-0 bg-transparent p-0"
                />
                <Popover
                  open={modeHelpOpen}
                  onOpenChange={setModeHelpOpen}
                  label={s.mode.help}
                  place={{ side: 'bottom', align: 'end', sideOffset: 10 }}
                  className="grid w-80 grid-cols-[auto_1fr] items-start gap-x-2.5 gap-y-3 p-3.5 text-ctl-sm"
                  trigger={
                    <button
                      type="button"
                      aria-label={s.mode.help}
                      className={cn(
                        'grid size-6 cursor-pointer place-items-center rounded-full text-muted transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)] hovered:text-text',
                        FOCUS_RING,
                      )}
                    >
                      <InfoIcon className="size-3.75" aria-hidden />
                    </button>
                  }
                >
                  <ModeLine
                    chip={
                      <Chip className="h-5.5 justify-center border border-line-strong px-2.5 font-semibold text-text">
                        {s.mode.fast}
                      </Chip>
                    }
                    line={s.mode.fastExplain}
                  />
                  <ModeLine
                    chip={
                      <Chip tone="ink" className="h-5.5 justify-center px-2.5 font-semibold">
                        {s.mode.precise}
                      </Chip>
                    }
                    line={s.mode.preciseExplain}
                  />
                  <p className="col-span-2 border-t border-line pt-2.5 text-label text-muted">{lands}</p>
                </Popover>
              </div>

              <button
                type="submit"
                disabled={submitting || uploads.uploading}
                aria-label={submitting ? s.starting : s.submit}
                title={s.submit}
                data-testid="studio-prompt-submit"
                className={cn(buttonStyles({ variant: 'accent', size: 'icon' }), 'size-11 rounded-full')}
              >
                {submitting ? (
                  <CircleNotchIcon className="size-4.5 animate-spin" aria-hidden />
                ) : (
                  <ArrowUpIcon className="size-5" aria-hidden />
                )}
              </button>
            </div>
          </div>
        </form>

        {errorText && (
          <p role="alert" className="mt-2 text-center text-small text-danger">
            {errorText}
          </p>
        )}
      </div>

      <HomeFormatStrip selectedId={roundSize.formatId} onSelect={roundSize.onSelectPreset} />
    </section>
  )
}

/** One mode's chip and what it does. */
function ModeLine({ chip, line }: { chip: ReactNode; line: string }) {
  return (
    <div className="contents">
      {chip}
      <span className="leading-[1.35]">{line}</span>
    </div>
  )
}
