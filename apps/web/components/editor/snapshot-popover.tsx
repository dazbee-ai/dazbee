'use client'

// Editor Snapshot-to-Board popover (`mocks/08-snapshot`): camera button opening a frame radio list,
// Board page selector (when the board has >1 page), target Section picker (`New section: Snapshots`
// or existing sections on that page), and inline "Move into a project first" flow for loose Drafts.
import * as Popover from '@radix-ui/react-popover'
import { useEffect, useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { byCodeUnits, framesOf, OpenedBoard, orderedBoardPages, ProjectSummary } from '@dazbee/schema'

import { usePickedFrame, useShownPage } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { CameraIcon, CheckIcon, CircleNotchIcon, FolderIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { boardPath, brandPath, projectPath, projectsPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function SnapshotPopover({
  editor,
  workspaceId,
  brandId,
  designId,
  initialProjectId,
  initialProjectName,
  onSnapshotSent,
  onMovedProject,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designId: string
  initialProjectId: string | null
  initialProjectName: string | null
  onSnapshotSent: (boardId: string) => void
  onMovedProject?: (projectId: string, projectName: string) => void
}) {
  const t = useMessages()
  const b = t.editor.bridge
  const { design } = useLiveDesign(editor, 'held places')
  const shownPageId = useShownPage(editor)
  const pickedFrameId = usePickedFrame(editor)

  const [open, setOpen] = useState(false)

  // Auto-open Snapshot popover when navigated from Designs "Snapshot to board" (`?snapshot=1`).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('snapshot') !== '1') return
    params.delete('snapshot')
    const nextSearch = params.toString()
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`,
    )
    setOpen(true)
  }, [])
  const [projectId, setProjectId] = useState<string | null>(initialProjectId)
  const [projectName, setProjectName] = useState<string | null>(initialProjectName)
  const [board, setBoard] = useState<OpenedBoard | null>(null)
  const [loadingBoard, setLoadingBoard] = useState(false)

  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [chosenProjectId, setChosenProjectId] = useState<string>('')
  const [moving, setMoving] = useState(false)

  const [selectedFrameId, setSelectedFrameId] = useState<string>('')
  const [selectedPageId, setSelectedPageId] = useState<string>('')
  const [selectedSectionId, setSelectedSectionId] = useState<string>('__new__')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const frames = useMemo(() => framesOf(design, shownPageId), [design, shownPageId])

  useEffect(() => {
    if (!open) return
    const defaultId =
      pickedFrameId && frames.some(([id]) => id === pickedFrameId) ? pickedFrameId : (frames[0]?.[0] ?? '')
    setSelectedFrameId(defaultId)
    setError(null)
  }, [open, pickedFrameId, frames])

  // Load the project's board when open & projectId exists; else load active projects for Draft move-in.
  useEffect(() => {
    if (!open) return
    let active = true
    if (projectId) {
      setLoadingBoard(true)
      fetch(projectPath(workspaceId, brandId, projectId, 'board'))
        .then((res) => readJson(res))
        .then((raw) => {
          if (!active) return
          const parsed = OpenedBoard.parse(raw)
          setBoard(parsed)
          const pages = orderedBoardPages(parsed.content)
          const firstPageId = pages[0]?.id ?? 'p1'
          setSelectedPageId(firstPageId)
          setSelectedSectionId('__new__')
        })
        .catch(() => {
          if (active) setError(b.failed)
        })
        .finally(() => {
          if (active) setLoadingBoard(false)
        })
    } else {
      setLoadingProjects(true)
      fetch(`${projectsPath(workspaceId, brandId)}/data`)
        .then((res) => readJson(res))
        .then((raw) => {
          if (!active) return
          const list = ProjectSummary.array().parse(raw)
          setProjects(list)
          setChosenProjectId((prev) => prev || list[0]?.id || '')
        })
        .catch(() => {
          if (active) setError(b.moveFailed)
        })
        .finally(() => {
          if (active) setLoadingProjects(false)
        })
    }
    return () => {
      active = false
    }
  }, [open, projectId, workspaceId, brandId, b.failed, b.moveFailed])

  const boardPages = useMemo(() => (board ? orderedBoardPages(board.content) : []), [board])

  const sectionsOnPage = useMemo(() => {
    if (!board || !selectedPageId) return []
    const fallback = boardPages[0]?.id ?? 'p1'
    return Object.entries(board.content.sections)
      .filter(([, sec]) => (sec.pageId ?? fallback) === selectedPageId)
      .sort(([idA, a], [idB, bSec]) => byCodeUnits(a.order, bSec.order) || byCodeUnits(idA, idB))
  }, [board, selectedPageId, boardPages])

  const handleMoveIntoProject = async () => {
    if (!chosenProjectId || moving) return
    setMoving(true)
    setError(null)
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'designs', designId, 'data'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId: chosenProjectId }),
      })
      await readJson(res)
      const picked = projects.find((item) => item.id === chosenProjectId)
      const nextName = picked?.name ?? null
      setProjectId(chosenProjectId)
      setProjectName(nextName)
      if (nextName) onMovedProject?.(chosenProjectId, nextName)
    } catch {
      setError(b.moveFailed)
    } finally {
      setMoving(false)
    }
  }

  const handleSendSnapshot = async () => {
    if (!board || !selectedFrameId || sending) return
    setSending(true)
    setError(null)
    try {
      const frame = design.frames[selectedFrameId]
      const payload = {
        designId,
        frameId: selectedFrameId,
        ...(frame?.name ? { name: frame.name } : {}),
        ...(selectedPageId ? { pageId: selectedPageId } : {}),
        ...(selectedSectionId !== '__new__' ? { sectionId: selectedSectionId } : { sectionTitle: b.snapshotsTitle }),
      }
      const res = await fetch(boardPath(workspaceId, brandId, board.id, 'snapshot'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      await readJson(res)
      setOpen(false)
      onSnapshotSent(board.id)
    } catch {
      setError(b.failed)
    } finally {
      setSending(false)
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip label={b.snapshotButton} side="bottom">
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={b.snapshotButton}
            data-testid="editor-snapshot-button"
            className={cn(
              'studio-ghost grid size-[34px] shrink-0 cursor-pointer place-items-center rounded-full border text-text',
              open ? 'border-text bg-hover' : 'border-line bg-bg',
            )}
          >
            <CameraIcon size={16} aria-hidden />
          </button>
        </Popover.Trigger>
      </Tooltip>

      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={8}
          data-testid="editor-snapshot-popover"
          className="pop-in z-50 flex w-[min(340px,calc(100vw-24px))] flex-col gap-[4px] rounded-[16px] border border-line-strong bg-bg p-[8px] text-text shadow-popover outline-none"
        >
          {!projectId ? (
            <div className="flex flex-col gap-[10px] p-[6px]">
              <div className="flex flex-col gap-[4px]">
                <span className="text-[13.5px] font-semibold text-text">{b.moveFirstTitle}</span>
                <span className="text-[12px] leading-[1.4] text-muted">{b.moveFirstBody}</span>
              </div>

              {loadingProjects ? (
                <div className="flex items-center gap-2 py-2 text-[12px] text-muted">
                  <CircleNotchIcon size={14} className="animate-spin" aria-hidden />
                  <span>{b.loadingBoard}</span>
                </div>
              ) : projects.length === 0 ? (
                <p className="rounded-[10px] bg-surface px-3 py-2 text-[12px] text-muted">{b.noProjects}</p>
              ) : (
                <div className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                  {projects.map((proj) => {
                    const checked = chosenProjectId === proj.id
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={checked}
                        onClick={() => setChosenProjectId(proj.id)}
                        className={cn(
                          'studio-ghost flex min-h-[36px] w-full cursor-pointer items-center gap-[8px] rounded-[10px] px-[10px] text-start text-[13px]',
                          checked && 'bg-surface font-medium',
                        )}
                      >
                        <RadioDot checked={checked} />
                        <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
                        <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {error && <p className="text-[11.5px] text-danger">{error}</p>}

              <div className="flex items-center justify-end gap-[6px] border-t border-line pt-[8px]">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="studio-ghost inline-flex h-[34px] cursor-pointer items-center rounded-full border border-line px-[12px] text-[12.5px] font-medium text-text"
                >
                  {b.cancel}
                </button>
                <button
                  type="button"
                  disabled={!chosenProjectId || moving}
                  onClick={() => void handleMoveIntoProject()}
                  data-testid="snapshot-move-project"
                  className="studio-btn inline-flex h-[34px] cursor-pointer items-center gap-[6px] rounded-full bg-text px-[14px] text-[12.5px] font-semibold text-bg disabled:opacity-50"
                >
                  {moving && <CircleNotchIcon size={13} className="animate-spin" aria-hidden />}
                  <span>{moving ? b.moving : b.moveAndContinue}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <span className="px-[10px] pt-[6px] pb-[2px] text-[11.5px] text-muted">{b.snapshotOf}</span>

              {frames.length === 0 ? (
                <p className="px-[10px] py-[8px] text-[12.5px] text-muted">{b.noFrames}</p>
              ) : (
                <div className="flex max-h-44 flex-col gap-[2px] overflow-y-auto">
                  {frames.map(([id, frame]) => {
                    const checked = selectedFrameId === id
                    const maxW = 46
                    const maxH = 34
                    const ratio = frame.width > 0 && frame.height > 0 ? frame.width / frame.height : 1
                    const boxW = ratio >= 1 ? maxW : Math.max(18, Math.round(maxH * ratio))
                    const boxH = ratio >= 1 ? Math.max(18, Math.round(maxW / ratio)) : maxH
                    const dims = `${Math.round(frame.width)}×${Math.round(frame.height)}`
                    return (
                      <button
                        key={id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={checked}
                        onClick={() => setSelectedFrameId(id)}
                        className={cn(
                          'studio-ghost flex min-h-[44px] w-full cursor-pointer items-center gap-[8px] rounded-[10px] px-[10px] py-[5px] text-start text-[13px]',
                          checked && 'bg-surface',
                        )}
                      >
                        <RadioDot checked={checked} />
                        <span className="grid w-[48px] shrink-0 place-items-center">
                          <span
                            aria-hidden
                            className="block rounded-[3px] border border-line-strong bg-art-img"
                            style={{ width: boxW, height: boxH }}
                          />
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium text-text">{frame.name}</span>
                        <span className="shrink-0 font-mono text-[10.5px] text-muted tabular-nums">{dims}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              <span className="mx-[4px] my-[4px] h-px bg-line" />

              <div className="flex items-center justify-between gap-2 px-[10px] py-[2px] text-[11.5px]">
                <span className="text-muted">{b.intoBoardOf}</span>
                <span className="truncate font-semibold text-text">{projectName ?? board?.name ?? ''}</span>
              </div>

              {loadingBoard ? (
                <div className="flex items-center gap-2 px-[10px] py-[8px] text-[12px] text-muted">
                  <CircleNotchIcon size={14} className="animate-spin" aria-hidden />
                  <span>{b.loadingBoard}</span>
                </div>
              ) : (
                <>
                  {boardPages.length > 1 && (
                    <label
                      htmlFor="snapshot-board-page"
                      className="flex items-center justify-between gap-2 px-[10px] py-[4px] text-[12px]"
                    >
                      <span className="text-muted">{b.pageLabel}</span>
                      <select
                        id="snapshot-board-page"
                        name="snapshot-board-page"
                        value={selectedPageId}
                        onChange={(event) => {
                          setSelectedPageId(event.target.value)
                          setSelectedSectionId('__new__')
                        }}
                        className="h-[28px] max-w-[160px] rounded-[8px] border border-line bg-surface px-2 text-[12px] font-medium text-text focus:border-accent focus:outline-none"
                      >
                        {boardPages.map(({ id, page }) => (
                          <option key={id} value={id}>
                            {page.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="flex max-h-36 flex-col gap-[2px] overflow-y-auto">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={selectedSectionId === '__new__'}
                      onClick={() => setSelectedSectionId('__new__')}
                      className={cn(
                        'studio-ghost flex min-h-[34px] w-full cursor-pointer items-center gap-[8px] rounded-[10px] px-[10px] text-start text-[13px] text-text',
                        selectedSectionId === '__new__' && 'bg-surface/70 font-medium',
                      )}
                    >
                      <RadioDot checked={selectedSectionId === '__new__'} />
                      <span className="min-w-0 flex-1 truncate">{b.newSection}</span>
                    </button>

                    {sectionsOnPage.map(([secId, sec]) => {
                      const checked = selectedSectionId === secId
                      return (
                        <button
                          key={secId}
                          type="button"
                          role="menuitemradio"
                          aria-checked={checked}
                          onClick={() => setSelectedSectionId(secId)}
                          className={cn(
                            'studio-ghost flex min-h-[34px] w-full cursor-pointer items-center gap-[8px] rounded-[10px] px-[10px] text-start text-[13px] text-text',
                            checked && 'bg-surface/70 font-medium',
                          )}
                        >
                          <RadioDot checked={checked} />
                          <span className="min-w-0 flex-1 truncate">{sec.title}</span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              <span className="mx-[4px] my-[4px] h-px bg-line" />

              <p className="px-[10px] pb-[4px] text-[11.5px] leading-[1.4] text-muted">{b.helper}</p>

              {error && (
                <p role="alert" className="px-[10px] text-[11.5px] text-danger">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-[6px] px-[4px] pt-[2px] pb-[2px]">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setOpen(false)}
                  className="studio-ghost inline-flex h-[34px] cursor-pointer items-center rounded-full border border-line px-[12px] text-[12.5px] font-medium text-text disabled:opacity-50"
                >
                  {b.cancel}
                </button>
                <button
                  type="button"
                  disabled={!board || !selectedFrameId || sending}
                  onClick={() => void handleSendSnapshot()}
                  data-testid="snapshot-send-button"
                  className="studio-btn inline-flex h-[34px] cursor-pointer items-center gap-[6px] rounded-full border-[1.5px] border-text bg-text ps-[12px] pe-[14px] text-[12.5px] font-semibold text-bg disabled:opacity-50"
                >
                  {sending ? (
                    <CircleNotchIcon size={14} className="animate-spin" aria-hidden />
                  ) : (
                    <CameraIcon size={14} aria-hidden />
                  )}
                  <span>{sending ? b.sending : b.send}</span>
                </button>
              </div>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function RadioDot({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-[16px] shrink-0 place-items-center rounded-full border-[1.5px] border-text',
        checked ? 'bg-accent-solid text-on-accent' : 'bg-transparent',
      )}
    >
      {checked && <CheckIcon size={11} weight="bold" />}
    </span>
  )
}
