'use client'

// Save as template (#54): the design as the editor holds it now, named, for every brand of the
// workspace or this brand alone; for this brand alone, with no choice, for a member limited to some
// brands. The template keeps its own copy; editing this design later leaves it as it was.
import Link from 'next/link'
import { useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { type TemplateScope, TemplateSummary } from '@dazbee/schema'

import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { Button } from '@/components/ui/button.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

const SCOPES: readonly TemplateScope[] = ['brand', 'workspace']
const GROUP = 'grid grid-cols-2 gap-0.5 rounded-[0.625rem] bg-surface p-0.75'
const GROUP_ITEM = `h-7.5 ${TOUCH_FIELD} min-w-0 cursor-pointer truncate rounded-[0.4375rem] border border-transparent px-2 text-label font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:text-text aria-checked:border-line aria-checked:bg-card aria-checked:font-semibold aria-checked:text-text ${FOCUS_RING}`

/** The Save as template form, opened from the Share menu. */
export function TemplateForm({
  id,
  editor,
  workspaceId,
  brandId,
  brandName,
  designName,
  everyBrand,
  forEveryBrand,
  onClose,
}: {
  id: string
  editor: Editor
  workspaceId: string
  brandId: string
  brandName: string
  designName: string
  everyBrand: string
  /** Whether it offers every brand; else it saves for this brand alone. */
  forEveryBrand: boolean
  onClose?: () => void
}) {
  const t = useMessages()
  const [name, setName] = useState(designName)
  const [scope, setScope] = useState<TemplateScope>('brand')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<TemplateSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setError(null)
    setSaving(true)
    try {
      const response = await fetch(brandPath(workspaceId, brandId, 'templates', 'save'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), scope, content: editor.design() }),
      })
      setSaved(TemplateSummary.parse(await readJson(response)))
    } catch (reason) {
      setError(format(t.editor.templates.failed, { reason: reason instanceof Error ? reason.message : String(reason) }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-labelledby={`${id}-title`}
      data-testid="template"
      className={cn(
        POPOVER,
        'absolute end-0 top-full z-30 mt-2 flex w-[21.25rem] max-w-[calc(100vw-2rem)] flex-col gap-3 p-4',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="font-display text-[1rem] font-semibold tracking-tight">
          {t.editor.templates.title}
        </h2>
        {onClose && (
          <button
            type="button"
            data-close
            aria-label={t.editor.closePanel}
            onClick={onClose}
            className={cn(ICON_BUTTON, 'rounded-full')}
          >
            <XIcon size={15} aria-hidden />
          </button>
        )}
      </div>
      {saved ? (
        <>
          <p role="status" className="text-small">
            {format(t.editor.templates.saved, { name: saved.name })}
          </p>
          <Link
            href={brandPath(workspaceId, brandId, 'templates')}
            className="text-small font-medium text-accent-text hover:underline"
          >
            {t.editor.templates.see}
          </Link>
        </>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <input
            name="template-name"
            aria-label={t.editor.templates.name}
            placeholder={t.editor.templates.name}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
            maxLength={120}
            required
            className={cn(
              'h-9 w-full rounded-[0.625rem] border border-line bg-bg px-3 text-body text-text outline-none placeholder:text-subtle focus:border-accent focus-visible:outline-none!',
              TOUCH_FIELD,
            )}
          />
          {forEveryBrand && (
            <div className="flex flex-col gap-2">
              <span className="text-tiny text-muted">{t.editor.templates.for}</span>
              <RadioGroup
                label={t.editor.templates.for}
                options={SCOPES}
                value={scope}
                onPick={setScope}
                className={GROUP}
              >
                <Radio value="brand" data-scope="brand" className={GROUP_ITEM}>
                  {format(t.editor.templates.onlyBrand, { brand: brandName })}
                </Radio>
                <Radio value="workspace" data-scope="workspace" className={GROUP_ITEM}>
                  {everyBrand}
                </Radio>
              </RadioGroup>
            </div>
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={saving || !name.trim()}
            data-testid="template-save"
            className={cn('mt-1 w-full', TOUCH_FIELD)}
          >
            {saving ? t.editor.templates.saving : t.editor.templates.save}
          </Button>
          {error && (
            <p role="alert" className="text-tiny text-danger">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
