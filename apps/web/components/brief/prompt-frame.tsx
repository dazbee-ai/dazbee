'use client'

// The Home brief (`mocks/02-home`): the heading naming the brand, and the prompt box drawn as a picked
// frame, holding the words, what is attached, and the toolbar: attach, the project the takes land in,
// the round's size and the Brand kit; then Fast or Precise, the ⓘ that explains them, and send.
// Sending opens the project's board (or makes a draft board), starts the round on it and lands there.
import { useRouter } from 'next/navigation'
import { type FormEvent, type ReactNode, useRef, useState } from 'react'

import { AiJobRefused, type AiMode, OpenedBoard, type ProjectSummary, type StoredBrandKit } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import { Chip } from '@/components/ui/chip.tsx'
import { ArrowUpIcon, CircleNotchIcon, InfoIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { SegmentedControl } from '@/components/ui/radio-group.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { designName, refusalKey, refusedWords, sizeText, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

import { HomeAttachments, useHomeUploads } from './home-attachments.tsx'
import { HomeFormatStrip } from './home-format-strip.tsx'
import { HomeKitPopover, useHomeKitState } from './home-kit-popover.tsx'
import { HomeAttachMenu, type HomeReferenceDesign, HomeSizePopover, HomeTargetMenu } from './home-prompt-pickers.tsx'
import { SpaceMark } from './home-rulers.tsx'

export type { HomeReferenceDesign }

/** Where the prompt box's eight handles sit: its corners and the middles of its sides. */
const HANDLES = [
  '-top-1.5 -inset-s-1.5',
  '-top-1.5 start-[calc(50%-0.3125rem)]',
  '-top-1.5 -inset-e-1.5',
  'top-[calc(50%-0.3125rem)] -inset-s-1.5',
  'top-[calc(50%-0.3125rem)] -inset-e-1.5',
  '-bottom-1.5 -inset-s-1.5',
  '-bottom-1.5 start-[calc(50%-0.3125rem)]',
  '-bottom-1.5 -inset-e-1.5 bg-accent-solid',
] as const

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
  const [formatId, setFormatId] = useState<StudioFormatId | 'custom'>('social')
  const [size, setSize] = useState({ width: 1080, height: 1350 })
  const [mode, setMode] = useState<AiMode>('fast')
  const [modeHelpOpen, setModeHelpOpen] = useState(false)
  const [reference, setReference] = useState<HomeReferenceDesign | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const activeProject = projects.find((item) => item.id === selectedProjectId) ?? null

  const selectPreset = (id: StudioFormatId) => {
    const preset = STUDIO_FORMATS.find((item) => item.id === id)
    if (!preset) return
    setFormatId(id)
    setSize({ width: preset.width, height: preset.height })
  }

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
          size,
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
        className="mx-auto max-w-4xl text-center font-display text-[1.75rem] leading-[1.15] font-medium tracking-[-0.035em] text-text [font-stretch:96%] sm:text-[2.5rem] sm:leading-[2.875rem]"
      >
        <span>{titleBefore}</span>
        <span className="inline-block whitespace-nowrap">
          <span className="relative inline-block text-accent-text">
            <span>{brandName}</span>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-[calc(100%+1px)] hidden h-2.25 border-x border-accent sm:block"
            >
              <span className="absolute inset-x-0 top-1 border-t border-accent" />
              <span className="absolute start-1/2 top-2.5 -translate-x-1/2 rounded-[0.1875rem] bg-accent-solid px-1.5 py-0.25 font-mono text-[0.625rem] leading-[0.875rem] font-normal tracking-normal text-on-accent [font-stretch:100%] rtl:translate-x-1/2">
                {s.brandTag}
              </span>
            </span>
          </span>
          <span>{titleAfter}</span>
        </span>
      </h1>

      <SpaceMark label="50" className="hidden h-12.5 lg:block" />

      <div className="relative mt-8 w-full max-w-205 lg:mt-0">
        <div className="absolute inset-x-0 bottom-full mb-1 flex items-baseline justify-between gap-2 text-micro leading-[0.875rem]">
          <span className="truncate font-semibold text-accent-text">
            {format(s.promptEyebrow, { target: activeProject ? activeProject.name : s.drafts })}
          </span>
          <span className="shrink-0 font-mono text-muted tabular-nums">{sizeText(size.width, size.height)}</span>
        </div>

        <form
          id="studio-prompt-frame"
          onSubmit={(event) => void handleSubmit(event)}
          className="relative flex min-h-46 flex-col gap-2.5 rounded-[0.125rem] border-[1.5px] border-accent bg-prompt-bg ps-5 pe-3 pt-4.5 pb-3"
        >
          {HANDLES.map((place) => (
            <span
              key={place}
              aria-hidden
              className={cn(
                'pointer-events-none absolute z-[3] size-2.5 rounded-[0.0625rem] border-[1.5px] border-accent bg-bg',
                place,
              )}
            />
          ))}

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
            className="flex-1 resize-none bg-transparent text-[1.125rem] leading-normal text-text placeholder:text-muted focus:outline-none"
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

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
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
            <HomeSizePopover
              formatId={formatId}
              size={size}
              onSelectPreset={selectPreset}
              onApplyCustom={(next) => {
                setFormatId('custom')
                setSize(next)
              }}
            />
            <HomeKitPopover workspaceId={workspaceId} brandId={brandId} brandName={brandName} state={kitState} />

            <span className="flex-1" />

            <div className="flex shrink-0 items-center gap-0.5">
              <SegmentedControl
                look="ink"
                label={s.mode.label}
                options={MODES}
                labels={{ fast: s.mode.fast, precise: s.mode.precise }}
                value={mode}
                onPick={setMode}
                testId="studio-mode"
              />
              <Popover
                open={modeHelpOpen}
                onOpenChange={setModeHelpOpen}
                label={s.mode.help}
                place={{ side: 'bottom', align: 'end', sideOffset: 51, alignOffset: -58 }}
                className="flex w-80 flex-col gap-3 p-3.5 text-ctl-sm"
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
                    <Chip className="h-5.5 border border-line-strong px-2.5 font-semibold text-text">
                      {s.mode.fast}
                    </Chip>
                  }
                  line={s.mode.fastExplain}
                  lands={lands}
                />
                <ModeLine
                  chip={
                    <Chip tone="ink" className="h-5.5 px-2.5 font-semibold">
                      {s.mode.precise}
                    </Chip>
                  }
                  line={s.mode.preciseExplain}
                  lands={lands}
                />
              </Popover>
            </div>

            <button
              type="submit"
              disabled={submitting || uploads.uploading}
              aria-label={submitting ? s.starting : s.submit}
              title={s.submit}
              data-testid="studio-prompt-submit"
              className={cn(buttonStyles({ variant: 'accent', size: 'icon' }), 'size-12 border border-text')}
            >
              {submitting ? (
                <CircleNotchIcon className="size-4.5 animate-spin" aria-hidden />
              ) : (
                <ArrowUpIcon className="size-5" aria-hidden />
              )}
            </button>
          </div>
        </form>

        {errorText && (
          <p role="alert" className="mt-2 text-center text-small text-danger">
            {errorText}
          </p>
        )}
      </div>

      <HomeFormatStrip selectedId={formatId} onSelect={selectPreset} />
    </section>
  )
}

/** One mode's chip and what it does, and where the takes land. */
function ModeLine({ chip, line, lands }: { chip: ReactNode; line: string; lands: string }) {
  return (
    <div className="flex items-start gap-2.5">
      {chip}
      <span className="flex min-w-0 flex-col gap-0.5 leading-[1.35]">
        <span>{line}</span>
        <span className="font-mono text-micro text-muted">{lands}</span>
      </span>
    </div>
  )
}
