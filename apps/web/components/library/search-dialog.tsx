'use client'

// Workspace search dialog, dropped from the sidebar's search button over a faded page: searches
// designs, projects, and brands by name via `/w/[workspaceId]/search` for the current brand or
// every brand visible to the member. Arrows move, Enter opens, Esc closes.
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

import { type BrandSummary, SearchResults } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { NoMatch } from '@/components/ui/empty-state.tsx'
import { FolderIcon, ImageSquareIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

const DEBOUNCE_MS = 140

interface SearchHit {
  key: string
  group: 'designs' | 'projects' | 'brands'
  title: string
  meta: string
  href: string
  thumb?: string
  brandId?: string
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function SearchDialog({
  workspaceId,
  activeBrand,
  open,
  onOpenChange,
  returnFocusTo,
  anchor = 'centre',
}: {
  workspaceId: string
  activeBrand?: BrandSummary | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusTo?: RefObject<HTMLElement | null>
  /** Where it drops: beside the open or folded sidebar it opens from, or centred on a page without one. */
  anchor?: 'sidebar' | 'rail' | 'centre'
}) {
  const router = useRouter()
  const t = useMessages()
  const s = t.library.search
  const locale = useLocale()
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'brand' | 'all'>(activeBrand ? 'brand' : 'all')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(0)

  // Reset scope to current brand whenever the dialog opens on a brand page.
  useEffect(() => {
    if (!open) return
    setScope(activeBrand ? 'brand' : 'all')
    setActive(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open, activeBrand])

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
  const scopedBrandId = scope === 'brand' && activeBrand ? activeBrand.id : undefined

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
        const params = new URLSearchParams({ q: trimmed })
        if (scopedBrandId) params.set('brandId', scopedBrandId)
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
  }, [open, trimmed, scopedBrandId, workspaceId])

  const groups = useMemo(() => {
    if (!results) return []
    const sep = s.separator
    const showBrand = scope === 'all' || !activeBrand
    const designHits: SearchHit[] = results.designs.map((d) => {
      const place = d.projectName ?? s.draft
      const meta = showBrand ? `${place}${sep}${d.brandName}` : place
      return {
        key: `design-${d.id}`,
        group: 'designs',
        title: d.name,
        meta,
        href: brandPath(workspaceId, d.brandId, 'designs', d.id),
        thumb: brandPath(workspaceId, d.brandId, 'designs', d.id, 'thumbnail'),
      }
    })
    const projectHits: SearchHit[] = results.projects.map((p) => {
      const countText = counted(locale, s.designCount, p.designCount)
      return {
        key: `project-${p.id}`,
        group: 'projects',
        title: p.name,
        meta: `${p.brandName}${sep}${countText}`,
        href: brandPath(workspaceId, p.brandId, 'projects', p.id),
      }
    })
    const brandHits: SearchHit[] = results.brands.map((b) => {
      const projText = counted(locale, s.projectCount, b.projectCount)
      const desText = counted(locale, s.designCount, b.designCount)
      return {
        key: `brand-${b.id}`,
        group: 'brands',
        title: b.name,
        meta: `${projText}${sep}${desText}`,
        href: brandPath(workspaceId, b.id),
        brandId: b.id,
      }
    })
    return [
      { id: 'designs' as const, heading: s.designs, hits: designHits },
      { id: 'projects' as const, heading: s.projects, hits: projectHits },
      { id: 'brands' as const, heading: s.brands, hits: brandHits },
    ].filter((g) => g.hits.length > 0)
  }, [results, scope, activeBrand, workspaceId, locale, s])

  const flatHits = useMemo(() => groups.flatMap((g) => g.hits), [groups])

  useEffect(() => {
    listRef.current?.querySelector(`[data-hit-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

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
      className="fixed inset-0 z-50 bg-bg/55 transition-opacity duration-[var(--chrome)] ease-[var(--ease-out)]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={s.title}
        data-testid="search-dialog"
        className={cn(
          'pop-in absolute top-3 flex max-h-[min(36rem,calc(100dvh-1.5rem))] w-[min(37.5rem,calc(100vw-2rem))] flex-col',
          anchor === 'sidebar' && 'start-[16.25rem] w-[min(37.5rem,calc(100vw-17.25rem))]',
          anchor === 'rail' && 'start-[6rem] w-[min(37.5rem,calc(100vw-7rem))]',
          anchor === 'centre' && 'start-1/2 top-[12vh] -translate-x-1/2 rtl:translate-x-1/2',
          'overflow-hidden rounded-[1.25rem] border border-line bg-card text-text shadow-panel max-lg:inset-x-4 max-lg:w-auto max-lg:translate-x-0',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center gap-2.5 px-4.5',
            (trimmed || activeBrand) && 'border-b border-line',
          )}
        >
          <MagnifyingGlassIcon size={17} aria-hidden className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            name="workspace-search"
            type="text"
            role="combobox"
            aria-expanded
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
            className="h-full min-w-0 flex-1 bg-transparent text-[1rem] text-text caret-accent outline-none placeholder:text-muted focus-visible:outline-none!"
          />
          <kbd className="shrink-0 font-mono text-micro text-muted">{s.esc}</kbd>
        </div>

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={s.title}
          hidden={!trimmed && !activeBrand}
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

          {activeBrand && (
            <div className="flex items-center justify-between px-2.5 pt-2.5 pb-1.5 text-tiny text-muted">
              <span className="flex items-center gap-1">
                <span>
                  {scope === 'brand' && activeBrand ? format(s.inBrand, { brand: activeBrand.name }) : s.inEveryBrand}
                </span>
                {activeBrand && (
                  <>
                    <span aria-hidden>{s.separator.trim()}</span>
                    <button
                      type="button"
                      data-testid="search-scope-toggle"
                      onClick={() => setScope((now) => (now === 'brand' ? 'all' : 'brand'))}
                      className={cn(
                        'cursor-pointer rounded px-0.5 font-semibold text-text hover:underline',
                        FOCUS_RING,
                      )}
                    >
                      {scope === 'brand' ? s.everyBrand : format(s.onlyBrand, { brand: activeBrand.name })}
                    </button>
                  </>
                )}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** 40 × 40 leading picture for a search result: design thumbnail, project folder, or brand square. */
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
  if (hit.group === 'projects') {
    return (
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface text-muted">
        <FolderIcon size={18} aria-hidden />
      </span>
    )
  }
  return (
    <Avatar
      name={hit.title}
      shape="square"
      size="lg"
      colours={hit.brandId ? brandBadge(hit.brandId) : undefined}
      className="size-10 rounded-lg"
    />
  )
}
