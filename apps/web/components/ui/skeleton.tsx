// A grey stand-in for what is loading, shaped like it, as the mocks' `.sk` blocks are: the surface
// grey, radius 4, breathing gently (still under reduced motion). Its size and shape come from
// `className`; it is hidden from screen readers, which hear the page's own loading words.
import { cn } from '@/lib/cn.ts'

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden data-skeleton className={cn('studio-shim block rounded-sm bg-surface', className)} />
}
