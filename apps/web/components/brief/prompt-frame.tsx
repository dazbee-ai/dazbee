'use client'

// Studio Home cobalt-framed prompt box (`mocks/01-home`): Project/Drafts target picker, single
// Size dropdown synced with 8 proportional format slots, Fast/Precise segmented toggle + info card,
// paperclip attach (Upload images + Reference ad), preserved Brand kit picker, and Board round submit.
import * as Popover from '@radix-ui/react-popover'
import { useRouter } from 'next/navigation'
import { type FormEvent, useRef, useState } from 'react'

import {
  AiJobRefused,
  type AiMode,
  type AssetSummary,
  MAX_REFERENCES,
  OpenedBoard,
  type ProjectSummary,
  type StoredBrandKit,
} from '@dazbee/schema'

import { ArrowUpIcon, CircleNotchIcon, InfoIcon, XIcon } from '@/components/ui/icons.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import {
  designName,
  refusalKey,
  refusedWords,
  STUDIO_FORMATS,
  type StudioFormatId,
} from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { IMAGE_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

import { HomeFormatStrip } from './home-format-strip.tsx'
import { HomeKitPopover, useHomeKitState } from './home-kit-popover.tsx'
import {
  HomeAttachPopover,
  type HomeReferenceDesign,
  HomeSizePopover,
  HomeTargetPopover,
} from './home-prompt-pickers.tsx'

export type { HomeReferenceDesign }

interface UploadItem {
  key: string
  name: string
  progress: number
  asset?: AssetSummary
  error?: string
}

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

  const [words, setWords] = useState('')
  const [formatId, setFormatId] = useState<StudioFormatId | 'custom'>('social')
  const [size, setSize] = useState({ width: 1080, height: 1350 })
  const [mode, setMode] = useState<AiMode>('fast')
  const [modeHelpOpen, setModeHelpOpen] = useState(false)
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [reference, setReference] = useState<HomeReferenceDesign | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const activeProject = selectedProjectId
    ? (projects.find((item) => item.id === selectedProjectId) ?? null)
    : null
  const targetLabel = activeProject ? activeProject.name : s.drafts
  const dimsLabel = `${size.width}×${size.height}`

  const selectPreset = (id: StudioFormatId) => {
    const preset = STUDIO_FORMATS.find((item) => item.id === id)
    if (!preset) return
    setFormatId(id)
    setSize({ width: preset.width, height: preset.height })
  }

  const handleUploadFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    const room = Math.max(0, MAX_REFERENCES - uploads.length)
    for (const file of [...picked].slice(0, room)) {
      const key = crypto.randomUUID()
      const patch = (next: Partial<UploadItem>) =>
        setUploads((all) => all.map((item) => (item.key === key ? { ...item, ...next } : item)))
      setUploads((all) => [...all, { key, name: file.name, progress: 0 }])
      sendAsset(workspaceId, brandId, file, (progress) => patch({ progress }))
        .then((asset) => patch({ asset, progress: 1 }))
        .catch((err: unknown) =>
          patch({ error: err instanceof Error ? err.message : String(err) }),
        )
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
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
      let board: OpenedBoard
      if (activeProject) {
        const boardRes = await fetch(projectPath(workspaceId, brandId, activeProject.id, 'board'))
        board = OpenedBoard.parse(await readJson(boardRes))
      } else {
        const boardRes = await fetch(brandPath(workspaceId, brandId, 'boards'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: designName(trimmed) || t.library.untitled,
            projectId: null,
          }),
        })
        board = OpenedBoard.parse(await readJson(boardRes))
      }

      const sectionId = crypto.randomUUID()
      const takeIds = [
        crypto.randomUUID(),
        crypto.randomUUID(),
        crypto.randomUUID(),
        crypto.randomUUID(),
      ]
      const pictures = uploads
        .map((item) => item.asset?.id)
        .filter((id): id is string => Boolean(id))
        .slice(0, MAX_REFERENCES)

      const jobRes = await fetch(boardPath(workspaceId, brandId, board.id, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'round',
          sectionId,
          takeIds,
          words: trimmed,
          pictures,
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
      router.push(
        `${boardPath(workspaceId, brandId, board.id)}?section=${encodeURIComponent(sectionId)}`,
      )
    } catch {
      setErrorText(refusedWords('notStarted', t))
      setSubmitting(false)
    }
  }

  const [titleBefore, titleAfter = ''] = s.titleTemplate.split('{brand}')
  const hasAttachments = reference !== null || uploads.length > 0
  const uploadingAny = uploads.some((u) => !u.asset && !u.error)

  return (
    <section aria-labelledby="studio-home-title" className="relative z-10 flex flex-col items-center">
      <h1
        id="studio-home-title"
        className="mx-auto max-w-4xl text-center font-display text-[32px] font-semibold tracking-[-0.025em] text-text sm:text-[42px] sm:leading-[1.15]"
      >
        <span>{titleBefore}</span>
        <span className="relative inline-block text-accent-text">
          <span>{brandName}</span>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -bottom-1.5 hidden flex-col items-center sm:flex"
          >
            <span className="h-[1px] w-full bg-accent/60" />
            <span className="mt-0.5 rounded-[3px] bg-accent-solid px-1.5 py-[1px] font-mono text-[9px] font-medium leading-none text-on-accent">
              {s.brandTag}
            </span>
          </span>
        </span>
        <span>{titleAfter}</span>
      </h1>

      <div className="relative mt-9 w-full max-w-[820px]">
        <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5 font-mono text-caption">
          <span className="truncate text-accent-text">
            {format(s.promptEyebrow, { target: targetLabel })}
          </span>
          <span className="shrink-0 text-subtle tabular-nums">{dimsLabel}</span>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="relative border border-accent bg-bg shadow-[0_12px_40px_-24px_rgb(51_85_255/0.35)]"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute -top-1 -inset-s-1 size-2 border border-accent bg-bg"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -top-1 -inset-e-1 size-2 border border-accent bg-bg"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-1 -inset-s-1 size-2 border border-accent bg-bg"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-1 -inset-e-1 size-2 border border-accent bg-bg"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-1 start-1/2 hidden size-2 -translate-x-1/2 border border-accent bg-bg sm:block"
          />

          <div className="flex flex-col p-4 pb-3">
            {hasAttachments && (
              <ul
                aria-label={t.home.attachments}
                className="mb-3 flex flex-wrap gap-2"
                data-testid="home-attachments"
              >
                {reference && (
                  <li className="group relative flex items-center gap-2 rounded-[10px] border border-line-strong bg-surface py-1 ps-1.5 pe-7">
                    <span className="size-8 overflow-hidden rounded-[6px] bg-raised">
                      {reference.cover && (
                        <img
                          src={designPictureSrc(workspaceId, brandId, reference, reference.cover)}
                          alt=""
                          className="size-full object-cover"
                        />
                      )}
                    </span>
                    <span className="max-w-32 truncate text-caption font-medium text-text">
                      {reference.name}
                    </span>
                    <button
                      type="button"
                      aria-label={format(t.home.remove, { name: reference.name })}
                      onClick={() => setReference(null)}
                      className="absolute inset-e-1.5 grid size-5 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
                    >
                      <XIcon size={11} />
                    </button>
                  </li>
                )}
                {uploads.map((item) => (
                  <li
                    key={item.key}
                    className={cn(
                      'group relative size-11 overflow-hidden rounded-[8px] border bg-raised',
                      item.error ? 'border-danger' : 'border-line-strong',
                    )}
                  >
                    {item.asset ? (
                      <img
                        src={brandPath(workspaceId, brandId, 'assets', item.asset.id, 'thumbnail')}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <span className="grid size-full place-items-center text-muted">
                        <CircleNotchIcon size={15} className="animate-spin" aria-hidden />
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={format(t.home.remove, { name: item.name })}
                      onClick={() =>
                        setUploads((all) => all.filter((entry) => entry.key !== item.key))
                      }
                      className="absolute inset-e-0.5 top-0.5 grid size-4 cursor-pointer place-items-center rounded-full bg-bg/90 text-text opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <XIcon size={10} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <textarea
              id="studio-prompt-words"
              name="prompt"
              rows={3}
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
              className="w-full resize-none bg-transparent text-[17px] leading-relaxed text-text placeholder:text-subtle focus:outline-none"
            />

            <input
              ref={fileInputRef}
              id="studio-prompt-files"
              name="studio-prompt-files"
              type="file"
              accept={IMAGE_ACCEPT}
              multiple
              onChange={(event) => handleUploadFiles(event.target.files)}
              className="sr-only"
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <HomeAttachPopover
                  workspaceId={workspaceId}
                  brandId={brandId}
                  references={references}
                  onUploadClick={() => fileInputRef.current?.click()}
                  onPickReference={setReference}
                />
                <HomeTargetPopover
                  brandName={brandName}
                  projects={projects}
                  selectedProjectId={selectedProjectId}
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
                <HomeKitPopover
                  workspaceId={workspaceId}
                  brandId={brandId}
                  brandName={brandName}
                  state={kitState}
                />
              </div>

              <div className="flex items-center gap-2">
                <Popover.Root open={modeHelpOpen} onOpenChange={setModeHelpOpen}>
                  <div className="flex items-center gap-1">
                    <div
                      role="radiogroup"
                      aria-label={s.mode.label}
                      className="inline-flex h-8 items-center rounded-full bg-cur p-0.5"
                    >
                      {(['fast', 'precise'] as const).map((choice) => {
                        const active = mode === choice
                        return (
                          <button
                            key={choice}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            data-testid={`studio-mode-${choice}`}
                            onClick={() => setMode(choice)}
                            className={cn(
                              'h-7 cursor-pointer rounded-full px-3 text-small font-medium transition-colors',
                              active ? 'bg-text text-bg' : 'text-muted hover:text-text',
                            )}
                          >
                            {s.mode[choice]}
                          </button>
                        )
                      })}
                    </div>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        aria-label={s.mode.help}
                        className="grid size-7 cursor-pointer place-items-center rounded-full text-subtle transition-colors hover:bg-hover hover:text-text"
                      >
                        <InfoIcon size={14} />
                      </button>
                    </Popover.Trigger>
                  </div>
                  <Popover.Portal>
                    <Popover.Content
                      side="bottom"
                      align="end"
                      sideOffset={10}
                      className="pop-in z-40 w-80 rounded-[16px] border border-line-strong bg-bg p-3.5 shadow-popover outline-none"
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex items-start gap-2.5">
                          <span className="shrink-0 rounded-full border border-line-strong bg-surface px-2.5 py-0.5 text-caption font-semibold text-text">
                            {s.mode.fast}
                          </span>
                          <div className="min-w-0">
                            <p className="text-small leading-snug text-text">{s.mode.fastExplain}</p>
                            <p className="mt-0.5 font-mono text-caption text-subtle">
                              {activeProject ? s.mode.landsBoard : s.mode.landsDraft}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                          <span className="shrink-0 rounded-full bg-text px-2.5 py-0.5 text-caption font-semibold text-bg">
                            {s.mode.precise}
                          </span>
                          <div className="min-w-0">
                            <p className="text-small leading-snug text-text">
                              {s.mode.preciseExplain}
                            </p>
                            <p className="mt-0.5 font-mono text-caption text-subtle">
                              {activeProject ? s.mode.landsBoard : s.mode.landsDraft}
                            </p>
                          </div>
                        </div>
                      </div>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>

                <button
                  type="submit"
                  disabled={submitting || uploadingAny}
                  aria-label={submitting ? s.starting : s.submit}
                  data-testid="studio-prompt-submit"
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-accent-solid text-on-accent shadow-[0_1px_0_rgb(255_255_255/0.18)_inset] transition-colors hover:bg-accent-solid-hover disabled:opacity-50"
                >
                  {submitting ? (
                    <CircleNotchIcon size={16} className="animate-spin" aria-hidden />
                  ) : (
                    <ArrowUpIcon size={17} weight="bold" aria-hidden />
                  )}
                </button>
              </div>
            </div>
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
