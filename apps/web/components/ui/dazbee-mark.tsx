import { cn } from '@/lib/cn.ts'

/**
 * Dazbee's Studio mark, as the mocks draw it: three stacked rounded bars, 18, 13 and 8 wide, stepping
 * down from ink to the cobalt accent, which `ringed` edges in ink, as the rail's mark is. Decorative;
 * the wordmark or accessible label sits beside it. `size` sets its width in pixels; `className` sets
 * its size in the app's units instead.
 */
export function DazbeeMark({
  size = 20,
  ringed = false,
  className,
}: {
  size?: number
  ringed?: boolean
  className?: string
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 18 19"
      {...(className ? {} : { width: size, height: (size * 19) / 18 })}
      className={cn('shrink-0', className)}
    >
      <rect y="0" width="18" height="5" rx="2.5" className="fill-text" />
      <rect y="7" width="13" height="5" rx="2.5" className="fill-text" />
      <rect
        x={ringed ? 0.5 : 0}
        y={ringed ? 14.5 : 14}
        width={ringed ? 7 : 8}
        height={ringed ? 4 : 5}
        rx={ringed ? 2 : 2.5}
        strokeWidth={ringed ? 1 : 0}
        className={cn('fill-accent', ringed && 'stroke-text')}
      />
    </svg>
  )
}
