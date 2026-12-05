'use client'

// Floating editor overlays and panels mounted inside EditorShell (`stage.tsx` stays well under max-lines).
import { Fragment } from 'react'

import type { Editor } from '@dazbee/editor'

import { AddFramePanel } from '@/components/editor/edit-panel/add-frame-panel.tsx'
import { EyedropperChrome } from '@/components/editor/edit-panel/eyedropper.tsx'
import { EditPanel } from '@/components/editor/edit-panel/panel-cards.tsx'
import { EmptyPageHint } from '@/components/editor/empty-page-hint.tsx'
import { FindReplacePanel } from '@/components/editor/find-replace-panel.tsx'
import { HiddenShownPill } from '@/components/editor/hidden-shown-pill.tsx'
import { SmallMenu } from '@/components/editor/menus/small-menu.tsx'
import { ZoomControl } from '@/components/editor/menus/zoom-control.tsx'
import { OpenFailureState } from '@/components/editor/opening-bee.tsx'
import { PagesButton, PagesPanel } from '@/components/editor/pages-panel.tsx'
import type { ChromeInsets } from '@/components/editor/stage-insets.ts'
import { VersionStage } from '@/components/editor/versions/version-bar.tsx'
import { VersionsPanel } from '@/components/editor/versions/versions-panel.tsx'
import { useValue, type ValueStore } from '@/lib/editor/value-store.ts'

import { assetBytes, fontLoader } from './editor-io.ts'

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
        <VersionStage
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
          loads={{
            assetBytes: (assetId) => assetBytes(workspaceId, brandId, assetId),
            ...fontLoader(workspaceId, brandId),
          }}
        />
      )}
      {shown && (
        <Fragment key={shownKey}>
          <SmallMenu editor={shown} rightClick={rightClickOpen} />
          <EditPanel editor={shown} workspaceId={workspaceId} brandId={brandId} />
          <AddFramePanel editor={shown} workspaceId={workspaceId} brandId={brandId} />
          <PagesPanel editor={shown} onRemoved={onRemoved} />
          <FindReplacePanel editor={shown} />
          <EmptyPageHint editor={shown} />
          <HiddenShownPill editor={shown} insets={chrome} />
        </Fragment>
      )}
      {editor && (
        <VersionsPanel
          editor={editor}
          workspaceId={workspaceId}
          brandId={brandId}
          designId={designId}
          status={status}
        />
      )}
      {editor && <EyedropperChrome editor={editor} onStart={onStartPicking} onEnd={onEndPicking} />}
    </>
  )
}

/** Pages and the zoom pill, reading the zoom from the store; on a phone (`inBar`) chips of the tab bar. */
export function PagesAndZoom({
  editor,
  store,
  inBar,
}: {
  editor: Editor | null
  store: ValueStore<number | null>
  inBar: boolean
}) {
  const zoom = useValue(store)
  return (
    <>
      <PagesButton editor={editor} inBar={inBar} />
      <ZoomControl zoom={editor ? zoom : null} editor={editor} inBar={inBar} />
    </>
  )
}
