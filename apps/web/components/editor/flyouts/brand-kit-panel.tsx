'use client'

// The Brand flyout: Brand kit and In this design tabs. Brand kit opens as a picker (5-column
// Colours, Text styles cards, Logos on light & dark grounds, and "Edit brand kit ›" footer link).
// Edit mode edits the kit inline with immediate sync to bound layers. "In this design" audits
// colours and gradients in the design with off-kit detection and colour swapping.
import { useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  type AssetSummary,
  bindablePropertyOf,
  boundValueOf,
  brandRef,
  brandTextStyleFamily,
  brandVariables,
  type Design,
  inBrandRoleOrder,
  LOGO_ROLE,
  type ValueKind,
} from '@dazbee/schema'

import { useFontCatalog, weightName } from '@/components/brand-kit/font-catalog.ts'
import { FontPreview } from '@/components/brand-kit/font-preview.tsx'
import { useKitSaver } from '@/components/brand-kit/kit-editor.tsx'
import { kitIsEmpty } from '@/components/brand-kit/kit-empty.ts'
import { kitLogo, knownAsset } from '@/components/brand-kit/kit-logo.ts'
import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { KitTroubleNotice } from '@/components/brand-kit/kit-trouble-notice.tsx'
import { KitUnreadable } from '@/components/brand-kit/kit-unreadable.tsx'
import { TextStyleSample } from '@/components/brand-kit/text-style-sample.tsx'
import { loadKit, useBrandKit, useKitTrouble } from '@/components/brand-kit/use-brand-kit.ts'
import { useEditorDesign, useSelection } from '@/components/editor/editor-hooks.ts'
import { CHIP } from '@/components/editor/styles.ts'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { CaretRightIcon, CheckIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf, hexText } from '@/lib/colour.ts'
import { placeAsset } from '@/lib/editor/place-asset.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BrandKitInlineEdit } from './brand-kit-inline-edit.tsx'
import { DesignColoursTab } from './design-colours-tab.tsx'
import { PanelTabs } from './panel-tabs.tsx'

type BrandTab = 'kit' | 'design'

function showsPicture(design: Design, id: string) {
  const node = design.nodes[id]
  return !!node && boundValueOf(node.type, node.props, 'image') !== undefined
}

function follows(design: Design, ids: string[], kind: ValueKind, token: string) {
  const refs = ids.flatMap((id) => {
    const node = design.nodes[id]
    if (!node) return []
    const property = bindablePropertyOf(node.type, kind)
    if (!property) return kind === 'color' ? [undefined] : []
    if (kind === 'image' && !showsPicture(design, id)) return []
    return [node.bindings?.[property]]
  })
  return refs.length > 0 && refs.every((ref) => ref === brandRef(token))
}

function useKitLogo(workspaceId: string, brandId: string, logoAssetId: string | null) {
  const [found, setFound] = useState<AssetSummary | undefined>(() => knownAsset(logoAssetId))
  useEffect(() => {
    let live = true
    void kitLogo(workspaceId, brandId, logoAssetId).then((asset) => {
      if (live) setFound(asset)
    })
    return () => {
      live = false
    }
  }, [workspaceId, brandId, logoAssetId])
  return found
}

export function BrandKitPanel(props: { editor: Editor; workspaceId: string; brandId: string }) {
  const t = useMessages().editor.brandKit
  const [tab, setTab] = useState<BrandTab>('kit')
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelTabs
        label={t.tabs}
        idPrefix="brand"
        shown={tab}
        onShow={setTab}
        tabs={[
          { id: 'kit', label: t.kitTab },
          { id: 'design', label: t.inDesign },
        ]}
      />
      <div
        role="tabpanel"
        id={`brand-${tab}`}
        aria-labelledby={`brand-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {tab === 'kit' ? (
          <KitPicker {...props} />
        ) : (
          <DesignColoursTab editor={props.editor} workspaceId={props.workspaceId} brandId={props.brandId} />
        )}
      </div>
    </div>
  )
}

function KitPicker({ editor, workspaceId, brandId }: { editor: Editor; workspaceId: string; brandId: string }) {
  const messages = useMessages()
  const t = messages.editor.brandKit
  const kit = useBrandKit(workspaceId, brandId)
  const trouble = useKitTrouble(brandId)
  const [editingKit, setEditing] = useState(false)
  const viewOnly = useViewOnly()
  const editing = editingKit && !viewOnly
  useEffect(() => {
    if (viewOnly) setEditing(false)
  }, [viewOnly])

  const { catalog } = useFontCatalog(workspaceId, brandId)
  const { design } = useEditorDesign(editor)
  const selection = useSelection(editor)
  const { change } = useKitSaver(workspaceId, brandId)
  const logoAsset = useKitLogo(workspaceId, brandId, kit?.logoAssetId ?? null)

  useEffect(() => {
    void loadKit(workspaceId, brandId)
  }, [workspaceId, brandId])

  if (!kit) {
    return trouble?.kind === 'unreadable' ? (
      <KitUnreadable brandId={brandId} tight />
    ) : (
      <div className="p-4 text-small text-muted" aria-busy="true" />
    )
  }

  const apply = (kind: ValueKind, token: string) => {
    editor.bindSelection(kind, follows(design, selection, kind, token) ? null : brandRef(token))
  }

  const textSelected = selection.some((id) => design.nodes[id]?.type === 'text')
  const pictureSelected = selection.some((id) => showsPicture(design, id))
  const followsLogo = follows(design, selection, 'image', LOGO_ROLE)
  const logoFollowable = brandVariables(kit, logoAsset)[brandRef(LOGO_ROLE)] !== undefined || followsLogo

  const placeLogo = () => {
    kitLogo(workspaceId, brandId, kit.logoAssetId).then(
      (asset) => {
        if (asset) placeAsset(editor, workspaceId, brandId, asset, undefined, { logo: { name: t.logo } })
      },
      () => undefined,
    )
  }

  if (editing) {
    return (
      <div
        ref={overlayScroll}
        data-testid="brand-kit"
        data-mode="edit"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <KitTroubleNotice brandId={brandId} className="px-1 pb-3" />
        <BrandKitInlineEdit
          workspaceId={workspaceId}
          brandId={brandId}
          kit={kit}
          catalog={catalog}
          change={change}
          onDone={() => setEditing(false)}
          binding={{
            follows: (kind, token) => follows(design, selection, kind, token),
            apply,
            canColor: selection.length > 0,
            canFont: textSelected,
            canTextStyle: textSelected,
          }}
        />
      </div>
    )
  }

  const logo = kit.logoAssetId ? brandPath(workspaceId, brandId, 'assets', kit.logoAssetId, 'thumbnail') : null
  const heading = 'text-caption font-semibold text-text'

  return (
    <div
      ref={overlayScroll}
      data-testid="brand-kit"
      data-mode="pick"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-4"
    >
      <KitTroubleNotice brandId={brandId} className="pb-3" />

      {kitIsEmpty(kit) ? (
        <EmptyState
          art="swatches"
          tight
          {...t.empty}
          action={
            !viewOnly && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className={buttonStyles({ variant: 'primary', size: 'md' })}
              >
                {t.setupAction}
              </button>
            )
          }
        />
      ) : (
        <ViewOnlyFieldset>
          <div className="flex flex-col gap-4">
            {kit.colors.length > 0 && (
              <section aria-labelledby="kit-colors" className="flex flex-col gap-2">
                <h3 id="kit-colors" className={heading}>
                  {t.colors}
                </h3>
                <ul className="grid grid-cols-5 gap-2">
                  {inBrandRoleOrder('color', kit.colors).map((c) => {
                    const on = follows(design, selection, 'color', c.token)
                    const name = kitEntryName(t.brandRoles, 'color', c)
                    return (
                      <li key={c.token} data-token={c.token}>
                        <button
                          type="button"
                          aria-label={format(on ? t.unbind : t.apply, { name })}
                          aria-pressed={on}
                          disabled={selection.length === 0}
                          title={`${name} · ${hexText(c.value)}`}
                          onClick={() => apply('color', c.token)}
                          className="group flex w-full cursor-pointer flex-col gap-1 text-start disabled:cursor-default"
                        >
                          <span
                            style={{ backgroundColor: hexOf(c.value) }}
                            className={cn(
                              'block aspect-square w-full rounded-[0.625rem] border border-line-strong transition-transform duration-[var(--chrome-fast)] group-enabled:group-hover:scale-105',
                              on && 'shadow-[0_0_0_2px_var(--side),0_0_0_4px_var(--accent)]',
                            )}
                          />
                          <span className="truncate text-micro text-muted">{name}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {kit.textStyles.length > 0 && (
              <section aria-labelledby="kit-text-styles" className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 id="kit-text-styles" className={heading}>
                  {t.textStyles}
                </h3>
                <ul className="flex flex-col gap-2">
                  {kit.textStyles.map((style) => {
                    const on = follows(design, selection, 'textLook', style.token)
                    const family = brandTextStyleFamily(kit, style)
                    const meta = [style.name, family, weightName(messages.editor.fonts.weights, style.fontWeight)]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      <li key={style.token} data-token={style.token}>
                        <button
                          type="button"
                          aria-label={format(on ? t.unbind : t.apply, { name: style.name })}
                          aria-pressed={on}
                          disabled={!textSelected}
                          onClick={() => apply('textLook', style.token)}
                          className={cn(
                            'flex w-full cursor-pointer items-center gap-2.5 rounded-[0.75rem] border border-line bg-bg px-3 py-2.5 text-start transition-colors duration-[var(--chrome-fast)] enabled:hover:border-line-strong enabled:hover:bg-hover disabled:cursor-default',
                            on && 'border-accent bg-accent-soft',
                          )}
                        >
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <TextStyleSample
                              workspaceId={workspaceId}
                              brandId={brandId}
                              style={style}
                              known={catalog.find((f) => f.family === family)}
                              family={family}
                            />
                            <span className="truncate font-mono text-micro text-muted">{meta}</span>
                          </span>
                          {on && <CheckIcon size={14} aria-hidden className="shrink-0 text-accent-text" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {kit.fonts.length > 0 && kit.textStyles.length === 0 && (
              <section aria-labelledby="kit-fonts" className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 id="kit-fonts" className={heading}>
                  {t.fonts}
                </h3>
                <ul className="flex flex-col gap-1.5">
                  {inBrandRoleOrder('font', kit.fonts).map((f) => {
                    const on = follows(design, selection, 'font', f.token)
                    const name = kitEntryName(t.brandRoles, 'font', f)
                    const family = catalog.find((x) => x.family === f.family)
                    return (
                      <li key={f.token} data-token={f.token}>
                        <button
                          type="button"
                          aria-label={format(on ? t.unbind : t.apply, { name })}
                          aria-pressed={on}
                          disabled={!textSelected}
                          onClick={() => apply('font', f.token)}
                          className={cn(
                            'flex w-full cursor-pointer items-center gap-2.5 rounded-[0.75rem] border border-line bg-bg px-3 py-2 text-start enabled:hover:border-line-strong enabled:hover:bg-hover disabled:cursor-default',
                            on && 'border-accent bg-accent-soft',
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            {family ? (
                              <FontPreview workspaceId={workspaceId} brandId={brandId} family={family} big />
                            ) : (
                              <span className="block truncate text-body font-semibold">{f.family}</span>
                            )}
                          </span>
                          <span className="shrink-0 text-micro text-muted">{name}</span>
                          {on && <CheckIcon size={14} aria-hidden className="shrink-0 text-accent-text" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {logo && (
              <section aria-labelledby="kit-logo" className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 id="kit-logo" className={heading}>
                  {t.logos}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {(['bg-white', 'bg-logo-dark'] as const).map((ground) => (
                    <button
                      key={ground}
                      type="button"
                      aria-label={t.placeLogo}
                      title={t.placeLogo}
                      data-testid="kit-logo-place"
                      onClick={() => placeLogo()}
                      className={cn(
                        'grid aspect-[1.4] cursor-pointer place-items-center overflow-hidden rounded-[0.75rem] border border-line p-3 hover:border-accent',
                        ground,
                      )}
                    >
                      <img src={logo} alt="" className="size-full object-contain" />
                    </button>
                  ))}
                </div>
                {logoFollowable && pictureSelected && (
                  <button
                    type="button"
                    aria-pressed={followsLogo}
                    onClick={() => apply('image', LOGO_ROLE)}
                    className={cn(CHIP, 'h-8 justify-center gap-1.5 aria-pressed:text-accent-text')}
                  >
                    {followsLogo && <CheckIcon size={13} aria-hidden />}
                    {followsLogo ? t.unfollowLogo : t.followLogo}
                  </button>
                )}
              </section>
            )}

            {!viewOnly && (
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  data-testid="edit-brand-kit"
                  className="flex h-9 w-full cursor-pointer items-center justify-between rounded-[0.625rem] px-2 text-small font-medium text-muted hover:bg-hover hover:text-text"
                >
                  <span>{t.editBrandKit}</span>
                  <CaretRightIcon size={13} aria-hidden className="rtl:rotate-180" />
                </button>
              </div>
            )}
          </div>
        </ViewOnlyFieldset>
      )}
    </div>
  )
}
