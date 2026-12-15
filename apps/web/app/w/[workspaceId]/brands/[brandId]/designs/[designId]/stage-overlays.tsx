'use client'

// Floating editor overlays and panels mounted inside EditorShell (`stage.tsx` stays well under max-lines).
import dynamic from 'next/dynamic'
import { Fragment, useEffect } from 'react'

import { type Editor, shortcutFor } from '@dazbee/editor'
import { composingKey, inField, isStageField } from '@dazbee/editor/dom-input'

import { fontLoader } from '@/components/brand-kit/font-loader.ts'
import { AddFramePanel } from '@/components/editor/edit-panel/add-frame-panel.tsx'
import { EyedropperChrome } from '@/components/editor/edit-panel/eyedropper.tsx'
import { EditPanel } from '@/components/editor/edit-panel/panel-cards.tsx'
import { editState, type Flyout, setOpen, useEditState } from '@/components/editor/edit-store.ts'
import { EmptyPageHint } from '@/components/editor/empty-page-hint.tsx'
import { LayersPanel } from '@/components/editor/flyouts/layers-panel.tsx'
import { FromBoardBanner } from '@/components/editor/from-board-banner.tsx'
import { HiddenShownPill } from '@/components/editor/hidden-shown-pill.tsx'
import { SmallMenu } from '@/components/editor/menus/small-menu.tsx'
import { ZoomControl } from '@/components/editor/menus/zoom-control.tsx'
import { LayersSkeleton, OpenFailureState } from '@/components/editor/opening-state.tsx'
import { UnfinishedPill } from '@/components/editor/retry-layers.tsx'
import type { ChromeInsets } from '@/components/editor/stage-insets.ts'
import { leaveVersions, useSaveVersionKey, viewing } from '@/components/editor/versions/use-versions.ts'
import { useValue, type ValueStore } from '@/lib/editor/value-store.ts'

import { assetBytes } from './editor-io.ts'

const FindReplacePanel = dynamic(
  () => import('@/components/editor/find-replace-panel.tsx').then((m) => m.FindReplacePanel),
  { ssr: false },
)
const VersionStage = dynamic(() => import('@/components/editor/versions/version-bar.tsx').then((m) => m.VersionStage), {
  ssr: false,
})
const AssetLibrary = dynamic(
  () => import('@/components/editor/flyouts/asset-library.tsx').then((m) => m.AssetLibrary),
  { ssr: false },
)
const BrandKitPanel = dynamic(
  () => import('@/components/editor/flyouts/brand-kit-panel.tsx').then((m) => m.BrandKitPanel),
  { ssr: false },
)
const VariantsPanel = dynamic(
  () => import('@/components/editor/variants/variants-panel.tsx').then((m) => m.VariantsPanel),
  { ssr: false },
)
const PagesPanel = dynamic(() => import('@/components/editor/pages-panel.tsx').then((m) => m.PagesPanel), {
  ssr: false,
})
const VersionsPanel = dynamic(
  () => import('@/components/editor/versions/versions-panel.tsx').then((m) => m.VersionsPanel),
  { ssr: false },
)

const FIND_CARD = '[data-testid="find-replace"]'
const FIND_FIELD = '[data-find-field]'

export function StageOverlays({
  editor,
  shown,
  shownKey,
  workspaceId,
  brandId,
  designId,
  designName,
  status,
  zoom,
  chrome,
  viewOnly,
  rightClickOpen,
  onRemoved,
  onStartPicking,
  onEndPicking,
}: {
  editor: Editor | null
  shown: Editor | null
  shownKey: string
  workspaceId: string
  brandId: string
  designId: string
  designName: string
  status: ValueStore<string>
  zoom: ValueStore<number | null>
  chrome: ChromeInsets | null
  viewOnly: boolean
  rightClickOpen: boolean
  onRemoved: (message: string) => void
  onStartPicking: (text: string) => void
  onEndPicking: () => void
}) {
  return (
    <>
      <OpenFailureState status={status} workspaceId={workspaceId} brandId={brandId} />
      {editor && (
        <LazyVersionStage
          {...{
            editor,
            workspaceId,
            brandId,
            designId,
            status,
            zoom,
            designName,
            insets: chrome,
            onRestored: onRemoved,
            writes: !viewOnly,
          }}
        />
      )}
      {shown && (
        <Fragment key={shownKey}>
          <SmallMenu editor={shown} rightClick={rightClickOpen} />
          <EditPanel editor={shown} workspaceId={workspaceId} brandId={brandId} />
          <AddFramePanel editor={shown} />
          <LazyFindReplace editor={shown} />
          <EmptyPageHint editor={shown} />
          <HiddenShownPill editor={shown} insets={chrome} />
          <UnfinishedPill editor={shown} />
        </Fragment>
      )}
      {editor && <SaveVersionKey editor={editor} />}
      {editor && <EyedropperChrome editor={editor} onStart={onStartPicking} onEnd={onEndPicking} />}
    </>
  )
}

/** The zoom at the dock's end, reading it from the store. */
export function Zoom({ editor, store }: { editor: Editor | null; store: ValueStore<number | null> }) {
  const zoom = useValue(store)
  return <ZoomControl zoom={editor ? zoom : null} editor={editor} />
}

/** Lazily renders only the active left flyout, code-splitting every non-default flyout panel. */
export function StageFlyout({
  id,
  editor,
  shown,
  shownKey,
  workspaceId,
  brandId,
  brandName,
  projectId,
  designId,
  sourceBoardId,
  sourceTakeCount,
  uploaded,
  status,
  onRemoved,
}: {
  id: Flyout
  editor: Editor | null
  shown: Editor | null
  shownKey: string
  workspaceId: string
  brandId: string
  brandName: string
  projectId: string | null
  designId: string
  sourceBoardId: string | null
  sourceTakeCount: number | null
  uploaded: number
  status: ValueStore<string>
  onRemoved: (message: string) => void
}) {
  if (!editor || !shown) return id === 'layers' ? <LayersSkeleton /> : null
  if (id === 'layers')
    return (
      <LayersPanel
        key={shownKey}
        editor={shown}
        header={
          sourceBoardId ? (
            <FromBoardBanner
              workspaceId={workspaceId}
              brandId={brandId}
              boardId={sourceBoardId}
              takeCount={sourceTakeCount}
            />
          ) : undefined
        }
      />
    )
  if (id === 'assets')
    return <AssetLibrary {...{ editor, workspaceId, brandId, projectId, designId }} changed={uploaded} />
  if (id === 'brand') return <BrandKitPanel {...{ editor, workspaceId, brandId }} />
  if (id === 'variants') return <VariantsPanel {...{ editor: shown, workspaceId, brandId, brandName }} />
  if (id === 'pages') return <PagesPanel key={shownKey} editor={shown} onRemoved={onRemoved} />
  if (id === 'versions') return <VersionsPanel {...{ editor, workspaceId, brandId, designId, status }} />
  return null
}

/** Keeps Ctrl+F working while deferring the FindReplacePanel chunk until opened. */
function LazyFindReplace({ editor }: { editor: Editor }) {
  const open = useEditState((s) => s.open === 'findReplace')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutFor(e) !== 'findReplace' || composingKey(e)) return
      const inCard = e.target instanceof Element && e.target.closest(FIND_CARD) !== null
      if (!inCard && (inField(e.target) || isStageField(e.target))) return
      e.preventDefault()
      if (editState().open !== 'findReplace') setOpen('findReplace')
      else document.querySelector<HTMLInputElement>(FIND_FIELD)?.select()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])
  if (!open) return null
  return <FindReplacePanel editor={editor} />
}

/** Keeps version cleanup active while deferring the VersionStage chunk until a version is viewed. */
function LazyVersionStage({
  editor,
  workspaceId,
  brandId,
  designId,
  designName,
  status,
  zoom,
  insets,
  onRestored,
  writes,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designId: string
  designName: string
  status: ValueStore<string>
  zoom: ValueStore<number | null>
  insets: ChromeInsets | null
  onRestored: (words: string) => void
  writes: boolean
}) {
  const shown = useValue(viewing)
  useEffect(() => leaveVersions, [])
  if (!shown) return null
  return (
    <VersionStage
      {...{ editor, workspaceId, brandId, designId, status, zoom, designName, insets, onRestored, writes }}
      loads={{
        assetBytes: (assetId) => assetBytes(workspaceId, brandId, assetId),
        ...fontLoader(workspaceId, brandId),
      }}
    />
  )
}

/** Holds Ctrl+Alt+S, Save version, without statically importing the full VersionsPanel module. */
function SaveVersionKey({ editor }: { editor: Editor }) {
  useSaveVersionKey(editor)
  return null
}
