// The project page while it loads: grey blocks where the breadcrumb, the name, the board, the brief
// and the reference pictures go.
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'

/** How many reference pictures the page sketches while it loads. */
const PICTURES = 3

export default function ProjectLoading() {
  return (
    <LibraryShell>
      <Skeleton className="h-5 w-48" />
      <Skeleton className="mt-3 h-11.5 w-96 max-w-full" />
      <Skeleton className="mt-1.5 h-4 w-60" />
      <div className="mt-6.5 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
        <Skeleton className="h-105 rounded-[0.875rem]" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-49 rounded-[1.25rem]" />
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: PICTURES }, (_, index) => (
              <Skeleton key={index} className="aspect-square rounded-[0.625rem]" />
            ))}
          </div>
        </div>
      </div>
    </LibraryShell>
  )
}
