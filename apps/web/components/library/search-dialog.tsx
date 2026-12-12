'use client'

// Brand search dialog, opened from Home's search button or Cmd/Ctrl+K over a faded page: searches
// the active brand's designs and projects by name via `/w/[workspaceId]/search`. Arrows move,
// Enter opens, Esc closes.
import { useRouter } from 'next/navigation'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

import { SearchResults } from '@dazbee/schema'

import { NoMatch } from '@/components/ui/empty-state.tsx'
import { FolderIcon, ImageSquareIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted } from '@/lib/i18n/index.ts'

const DEBOUNCE_MS = 140

interface SearchHit {
  key: string
  group: 'designs' | 'projects'
  title: string
  meta: string
  href: string
  thumb?: string
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function SearchDialog({
  workspaceId,
  brandId,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  workspaceId: string
  brandId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusTo?: RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const t = useMessages()
  const s = t.library.search
  const locale = useLocale()
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!open) return
    setActive(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  const close = useCallback(() => {
    onOpenChange(false)
    setQuery('')
    setResults(null)
    setFailed(false)
    setActive(0)
    requestAnimationFrame(() => returnFocusTo?.current?.focus())
  }, [onOpenChange, returnFocusTo])

  // Cmd/Ctrl+K outside editable fields toggles the workspace search dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        if (!open && isEditableTarget(event.target)) return
        event.preventDefault()
        if (open) close()
        else onOpenChange(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange, close])

  const trimmed = query.trim()

  // Debounced live fetch with cancellation so stale requests never overwrite newer results.
  useEffect(() => {
    if (!open) return
    if (!trimmed) {
      setResults(null)
      setLoading(false)
      setFailed(false)
      setActive(0)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: trimmed, brandId })
        const response = await fetch(`${workspacePath(workspaceId, 'search')}?${params.toString()}`, {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const parsed = SearchResults.parse(await response.json())
        if (!controller.signal.aborted) {
          setResults(parsed)
          setActive(0)
          setLoading(false)
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return
        setResults(null)
        setFailed(true)
        setLoading(false)
      }
    }, DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, trimmed, brandId, workspaceId])

  const groups = useMemo(() => {
    if (!results) return []
    const designHits: SearchHit[] = results.designs.map((d) => ({
      key: `design-${d.id}`,
      group: 'designs',
      title: d.name,
      meta: d.projectName ?? s.draft,
      href: brandPath(workspaceId, d.brandId, 'designs', d.id),
      thumb: brandPath(workspaceId, d.brandId, 'designs', d.id, 'thumbnail'),
    }))
    const projectHits: SearchHit[] = results.projects.map((p) => ({
      key: `project-${p.id}`,
      group: 'projects',
      title: p.name,
      meta: counted(locale, s.designCount, p.designCount),
      href: brandPath(workspaceId, p.brandId, 'projects', p.id),
    }))
    return [
      { id: 'designs' as const, heading: s.designs, hits: designHits },
      { id: 'projects' as const, heading: s.projects, hits: projectHits },
    ].filter((g) => g.hits.length > 0)
  }, [results, workspaceId, locale, s])

  const flatHits = useMemo(() => groups.flatMap((g) => g.hits), [groups])

  useEffect(() => {
    listRef.current?.querySelector(`[data-hit-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  // Trap Tab focus inside the open modal dialog.
  useEffect(() => {
    if (!open) return
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusables = [
        ...dialogRef.current.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ]
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onTab)
    return () => window.removeEventListener('keydown', onTab)
  }, [open])

  if (!open) return null

  const openHit = (hit: SearchHit) => {
    close()
    router.push(hit.href)
  }

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((n) => (flatHits.length === 0 ? 0 : Math.min(n + 1, flatHits.length - 1)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((n) => Math.max(n - 1, 0))
    } else if (event.key === 'Enter') {
      const hit = flatHits[active]
      if (!hit) return
      event.preventDefault()
      openHit(hit)
    }
  }

  const noMatch = Boolean(trimmed) && !loading && !failed && results !== null && flatHits.length === 0
  const listId = `${id}-list`
  let hitIndex = 0

  return (
    <div
      role="presentation"
      data-testid="search-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-bg/55 px-4 pt-[12vh] transition-opacity duration-[var(--chrome)] ease-[var(--ease-out)]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={s.title}
        data-testid="search-dialog"
        className="pop-in flex max-h-[min(36rem,84dvh)] w-full max-w-[37.5rem] flex-col overflow-hidden rounded-card border border-line-strong bg-card text-text shadow-panel"
      >
        <div className={cn('flex h-14 shrink-0 items-center gap-2.5 px-4.5', trimmed && 'border-b border-line')}>
          <MagnifyingGlassIcon size={17} aria-hidden className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            name="workspace-search"
            type="text"
            role="combobox"
            aria-expanded={Boolean(trimmed)}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flatHits[active] ? `${id}-hit-${active}` : undefined}
            aria-label={s.title}
            placeholder={s.placeholder}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent text-ctl-lg text-text caret-accent outline-none placeholder:text-muted focus-visible:outline-none!"
          />
          <kbd className="shrink-0 font-mono text-micro text-muted">{s.esc}</kbd>
        </div>

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={s.title}
          hidden={!trimmed}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2"
        >
          {trimmed && loading && flatHits.length === 0 && (
            <p className="px-2.5 py-6 text-center text-small text-muted" role="status">
              {s.searching}
            </p>
          )}
          {failed && (
            <p className="px-2.5 py-6 text-center text-small text-danger" role="alert">
              {s.failed}
            </p>
          )}
          {noMatch && (
            <div data-testid="search-no-match">
              <NoMatch query={trimmed} className="py-5" />
            </div>
          )}

          {groups.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`${id}-group-${group.id}`}>
              <div id={`${id}-group-${group.id}`} className="px-2.5 pt-2 pb-1 text-tiny text-muted">
                {group.heading}
              </div>
              {group.hits.map((hit) => {
                const idx = hitIndex++
                const isSelected = idx === active
                return (
                  <button
                    key={hit.key}
                    id={`${id}-hit-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-hit-index={idx}
                    data-search-group={hit.group}
                    onPointerMove={() => idx !== active && setActive(idx)}
                    onClick={() => openHit(hit)}
                    className={cn(
                      'flex h-14 w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 text-start transition-colors duration-[var(--chrome-fast)]',
                      isSelected ? 'bg-accent-soft' : 'hover:bg-hover',
                      FOCUS_RING,
                    )}
                  >
                    <HitPicture hit={hit} />
                    <span className="min-w-0 flex-1 leading-[1.25]">
                      <span
                        className={cn(
                          'block truncate text-body text-text',
                          isSelected ? 'font-semibold' : 'font-normal',
                        )}
                      >
                        {hit.title}
                      </span>
                      <span className="block truncate text-tiny text-muted">{hit.meta}</span>
                    </span>
                    {isSelected && <kbd className="shrink-0 font-mono text-micro text-muted">{s.enter}</kbd>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** 40 × 40 leading picture for a search result: design thumbnail or project folder. */
function HitPicture({ hit }: { hit: SearchHit }) {
  const [imgFailed, setImgFailed] = useState(false)
  if (hit.group === 'designs') {
    if (hit.thumb && !imgFailed) {
      return (
        <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-surface">
          <img src={hit.thumb} alt="" className="size-full object-cover" onError={() => setImgFailed(true)} />
        </span>
      )
    }
    return (
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface text-muted">
        <ImageSquareIcon size={18} aria-hidden />
      </span>
    )
  }
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface text-muted">
      <FolderIcon size={18} aria-hidden />
    </span>
  )
}
