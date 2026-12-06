// The Projects page while it loads: grey blocks where the title, the tabs and the project cards go.
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'

/** How many project cards the page sketches while it loads. */
const CARDS = 3

export default function ProjectsLoading() {
  return (
    <LibraryShell>
      <Skeleton className="h-11.5 w-56" />
      <div className="mt-5 flex gap-1">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: CARDS }, (_, index) => (
          <div key={index} className="flex flex-col gap-1.5">
            <Skeleton className="h-67.5 rounded-[0.875rem]" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3.5 w-32" />
          </div>
        ))}
      </div>
    </LibraryShell>
  )
}
