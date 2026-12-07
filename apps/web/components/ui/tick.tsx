import { CheckIcon, MinusIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'

/**
 * A tick that shows whether a part is picked, as a filled or empty box; a dash when only some of a
 * set are. On glass an empty box's edge takes the muted text's shade, which reads over whatever ad
 * lies behind the glass, and the text colour in a lit row. `look` fills a picked box in cobalt
 * (`accent`), or in the text colour (`ink`), as the Home brief's Brand kit picker draws it.
 */
export function Tick({ on, look = 'accent' }: { on: boolean | 'mixed'; look?: 'accent' | 'ink' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-4 shrink-0 place-items-center rounded-[0.25rem] border-[1.5px]',
        on
          ? look === 'ink'
            ? 'border-accent-solid bg-accent-solid text-on-accent'
            : 'border-accent-solid bg-accent-solid text-on-accent'
          : 'border-line-strong in-[.surface-frost]:border-muted',
      )}
    >
      {on === 'mixed' ? <MinusIcon size={10} weight="bold" /> : on && <CheckIcon size={10} weight="bold" />}
    </span>
  )
}
