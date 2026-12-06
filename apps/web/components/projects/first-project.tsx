'use client'

// The Projects page while a brand has no projects (`mocks/03-projects` projects-empty): a wide card
// with the folder drawing, Start your first project, New project and Start a draft, then the three
// steps a project goes through.
import Link from 'next/link'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { PlusIcon, SquaresFourIcon, StackIcon, TextLinesIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

const STEP_ICONS = [TextLinesIcon, SquaresFourIcon, StackIcon] as const

export function FirstProject({
  workspaceId,
  brandId,
  onNewProject,
}: {
  workspaceId: string
  brandId: string
  onNewProject: () => void
}) {
  const p = useMessages().projects
  const f = p.first
  return (
    <div className="mt-7.5 flex flex-col gap-5">
      <EmptyState
        row
        art="folder"
        title={f.title}
        line={f.line}
        className="rounded-3xl border border-line bg-card pe-10 [&_h2]:text-heading-lg [&_p]:text-ctl"
        action={
          <Button variant="primary" size="lg" onClick={onNewProject} className="ps-3.5">
            <PlusIcon aria-hidden className="size-4" />
            {p.newProject}
          </Button>
        }
        secondary={
          <Link href={brandPath(workspaceId, brandId)} className={buttonStyles({ variant: 'outline', size: 'lg' })}>
            {f.startDraft}
          </Link>
        }
      />
      <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {f.steps.map((step, index) => {
          const Icon = STEP_ICONS[index] ?? TextLinesIcon
          return (
            <li key={step.title} className="flex items-start gap-3.5 rounded-[1.125rem] bg-surface p-4.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-accent-text">
                <Icon aria-hidden className="size-4.5" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-mono text-micro text-accent-text">{String(index + 1).padStart(2, '0')}</span>
                <span className="text-body font-semibold text-text">{step.title}</span>
                <span className="mt-0.5 text-ctl-sm text-muted">{step.line}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
