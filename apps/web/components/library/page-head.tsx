// The top line of a Library page (Brands, Designs, Templates, Brand kit), as the mocks draw it: the
// page's name large, a count beside it in the mono face, and the page's buttons at the end.
import type { ReactNode } from 'react'

export function PageHead({ title, meta, children }: { title: string; meta?: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-11.5 flex-wrap items-center gap-x-4 gap-y-2">
      <h1
        className="font-display text-[2.5rem] leading-[2.875rem] font-medium tracking-[-0.035em] text-text max-sm:text-[1.75rem] max-sm:leading-[2.125rem]"
        style={{ fontStretch: '96%' }}
      >
        {title}
      </h1>
      {meta && <span className="mt-2.5 font-mono text-tiny text-muted tabular-nums">{meta}</span>}
      {children && <div className="ms-auto flex items-center gap-4">{children}</div>}
    </div>
  )
}
