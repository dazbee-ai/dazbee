'use client'

// The Home brief (`mocks/02-home`): the heading naming the brand, and the prompt box drawn as a picked
// frame, holding the words, what is attached, and the toolbar: attach, the feed product, the project
// the takes land in, the round's size, the Brand kit, whether to plan or generate, and send.
// Sending opens the project's board (or makes a draft board) and lands there: Generate starts the
// round on it, and Plan asks the board chat for ideas to make four from, as the chat's ideas button does.
import { useRouter } from 'next/navigation'
import { type FormEvent, useRef, useState } from 'react'

import {
  AiJobRefused,
  AiJobStarted,
  BoardChatSummary,
  OpenedBoard,
  type ProjectSummary,
  type StoredBrandKit,
} from '@dazbee/schema'

import { SpaceMark } from '@/components/library/canvas-rulers.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { ArrowUpIcon, CircleNotchIcon } from '@/components/ui/icons.tsx'
import { SegmentedControl } from '@/components/ui/radio-group.tsx'
import { RoundSizePopover, useRoundSize } from '@/components/ui/round-size-popover.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { type BrandFeedProduct, useBrandProducts } from '@/lib/brand-products.ts'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import {
  designName,
  HOME_STARTS,
  type HomeBrief,
  homeChatSeed,
  homeIdeasMessage,
  homeRoundJob,
  type HomeStart,
  refusalKey,
  refusedWords,
} from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

import { HomeAttachments, useHomeUploads } from './home-attachments.tsx'
import { HomeFormatStrip } from './home-format-strip.tsx'
import { HomeKitPopover, useHomeKitState } from './home-kit-popover.tsx'
import { HomeProductPicker } from './home-product-picker.tsx'
import { HomeAttachMenu, type HomeReferenceDesign, HomeTargetMenu } from './home-prompt-pickers.tsx'

export type { HomeReferenceDesign }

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
  const { products } = useBrandProducts({ workspaceId, brandId })

  const [words, setWords] = useState('')
  const roundSize = useRoundSize()
  const [reference, setReference] = useState<HomeReferenceDesign | null>(null)
  const [product, setProduct] = useState<BrandFeedProduct | null>(null)
  const [start, setStart] = useState<HomeStart>('generate')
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
      const brief: HomeBrief = {
        words: trimmed,
        pictures: uploads.pictureIds,
        size: roundSize.size,
        kit: kitState.picks,
        reference: reference ? { designId: reference.id } : null,
        product,
      }

      if (start === 'plan') {
        const chatRes = await fetch(boardPath(workspaceId, brandId, board.id, 'chats'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        const chat = BoardChatSummary.parse(await readJson(chatRes))
        const ideasRes = await fetch(boardPath(workspaceId, brandId, board.id, 'chats', chat.id, 'messages'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(homeIdeasMessage(brief)),
        })
        if (!ideasRes.ok) {
          const body: unknown = await ideasRes.json().catch(() => null)
          const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
          setErrorText(refusedWords(refusalKey(refusal), t))
          setSubmitting(false)
          return
        }
        router.push(boardPath(workspaceId, brandId, board.id))
        return
      }

      const sectionId = crypto.randomUUID()
      const takeIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]

      const jobRes = await fetch(boardPath(workspaceId, brandId, board.id, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(homeRoundJob(brief, sectionId, takeIds)),
      })

      if (!jobRes.ok) {
        const body: unknown = await jobRes.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setErrorText(refusedWords(refusalKey(refusal), t))
        setSubmitting(false)
        return
      }

      const started = AiJobStarted.safeParse(await jobRes.json().catch(() => null))
      if (started.success) {
        await fetch(boardPath(workspaceId, brandId, board.id, 'chats', 'seed-home'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(homeChatSeed(brief, started.data.job, sectionId, takeIds)),
        }).catch(() => null)
      }

      aiJobStarted()
      router.push(`${boardPath(workspaceId, brandId, board.id)}?section=${encodeURIComponent(sectionId)}&from=home`)
    } catch {
      setErrorText(refusedWords('notStarted', t))
      setSubmitting(false)
    }
  }

  const submitLabel = start === 'plan' ? s.submitPlan : s.submit
  const [titleBefore, titleAfter = ''] = s.titleTemplate.split('{brand}')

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
            product={product}
            onRemoveProduct={() => setProduct(null)}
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

          <div className="flex items-center gap-2 border-t border-line pt-4">
            {/* One row: the tools shrink, the project's name cut short first, so Plan / Generate and send stay on its end. */}
            <div className="flex min-w-0 flex-1 items-center gap-1 [&>*]:min-w-0">
              <HomeAttachMenu
                workspaceId={workspaceId}
                brandId={brandId}
                references={references}
                onUploadClick={() => fileInputRef.current?.click()}
                onPickReference={setReference}
              />
              <HomeProductPicker
                workspaceId={workspaceId}
                brandId={brandId}
                products={products}
                picked={product}
                onPick={setProduct}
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
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <SegmentedControl
                look="track"
                label={s.start.label}
                options={HOME_STARTS}
                value={start}
                onPick={setStart}
                testId="studio-prompt-start"
                labels={{ plan: s.start.plan, generate: s.start.generate }}
                optionProps={(option) => ({
                  title: option === 'plan' ? s.start.planHint : s.start.generateHint,
                  'data-testid': `studio-prompt-start-${option}`,
                })}
              />
              <button
                type="submit"
                disabled={submitting || uploads.uploading}
                aria-label={submitting ? (start === 'plan' ? s.planning : s.starting) : submitLabel}
                title={submitLabel}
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
