'use client'

// The project page's side column (`mocks/03-projects` project): the brief in a card with Edit, its
// first paragraph in ink and the rest muted. Saves through the projects route.
import { useState } from 'react'

import { MAX_PROJECT_BRIEF, type ProjectSummary, type UpdateProject } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { FieldArea } from '@/components/ui/field.tsx'
import { TextLinesIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { briefParagraphs } from './project-cards.ts'

export function ProjectBrief({
  project,
  canEdit,
  onSave,
  onError,
}: {
  project: ProjectSummary
  canEdit: boolean
  /** Saves a change to the project through the projects route; rejects when it did not save. */
  onSave: (patch: UpdateProject) => Promise<unknown>
  onError: (message: string) => void
}) {
  const h = useMessages().projects.hub
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(project.brief)
  const [saving, setSaving] = useState(false)
  const paragraphs = briefParagraphs(project.brief)

  const saveBrief = async () => {
    setSaving(true)
    try {
      await onSave({ brief: draft.trim() })
      setEditing(false)
    } catch {
      onError(h.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      aria-labelledby="project-brief-heading"
      className="flex flex-col gap-2.5 min-w-0 rounded-card border border-line bg-card p-6 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="project-brief-heading" className="flex items-center gap-2 text-lead font-semibold text-text">
          <TextLinesIcon aria-hidden className="size-4" />
          {h.brief}
        </h2>
        {canEdit && !editing && (
          <button
            type="button"
            data-testid="edit-brief-button"
            onClick={() => {
              setDraft(project.brief)
              setEditing(true)
            }}
            className={cn(
              'cursor-pointer rounded-md text-ctl-sm font-semibold text-text transition-colors duration-[var(--chrome-fast)] hovered:text-accent-text',
              FOCUS_RING,
            )}
          >
            {h.edit}
          </button>
        )}
      </div>

      {editing ? (
        <div className="flex flex-col gap-2.5">
          <FieldArea
            name="project-brief"
            aria-labelledby="project-brief-heading"
            rows={6}
            maxLength={MAX_PROJECT_BRIEF}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={h.briefPlaceholder}
            autoFocus
          />
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="md" disabled={saving} onClick={() => setEditing(false)}>
              {h.cancel}
            </Button>
            <Button variant="primary" size="md" disabled={saving} onClick={() => void saveBrief()}>
              {saving ? h.saving : h.save}
            </Button>
          </div>
        </div>
      ) : paragraphs.length > 0 ? (
        paragraphs.map((paragraph, index) => (
          <p
            key={index}
            className={cn('text-body leading-[1.55] whitespace-pre-wrap', index === 0 ? 'text-text' : 'text-muted')}
          >
            {paragraph}
          </p>
        ))
      ) : (
        <p className="text-body text-muted">{h.noBrief}</p>
      )}
    </section>
  )
}
