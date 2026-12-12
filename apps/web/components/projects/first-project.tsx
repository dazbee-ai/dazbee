'use client'

// The Projects page while a brand has no projects: a centred folder illustration over the title and
// short explanation, followed by the three steps a project goes through.
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { SquaresFourIcon, StackIcon, TextLinesIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

const STEP_ICONS = [TextLinesIcon, SquaresFourIcon, StackIcon] as const

export function FirstProject() {
  const f = useMessages().projects.first
  return (
    <div className="mt-6 flex flex-col gap-8">
      <EmptyState
        art="folder"
        title={f.title}
        line={f.line}
        artClassName="h-72 w-111 max-w-full"
        className="px-4 pt-8 pb-4 [&_h2]:mt-5 [&_h2]:text-heading-lg [&_p]:max-w-115 [&_p]:text-ctl"
      />
      <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {f.steps.map((step, index) => {
          const Icon = STEP_ICONS[index] ?? TextLinesIcon
          return (
            <li key={step.title} className="flex items-start gap-3.5 border-t border-line-strong py-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-row bg-surface text-accent-text">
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
