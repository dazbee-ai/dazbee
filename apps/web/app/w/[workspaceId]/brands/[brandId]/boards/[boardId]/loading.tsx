// While the Board page reads its data: the folded rail in grey and the board's dot grid with a
// section's grey card and takes, so nothing jumps when the board arrives.
import { Skeleton } from '@/components/ui/skeleton.tsx'

export default function BoardLoading() {
  return (
    <div className="flex h-dvh w-full bg-bg">
      <div className="hidden w-21 shrink-0 flex-col items-center gap-1 border-e border-side-edge bg-side py-3.5 md:flex">
        <Skeleton className="h-11 w-13 rounded-xl" />
        <Skeleton className="mt-2.5 mb-3.5 size-11 rounded-xl" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-15 w-17 rounded-[0.875rem]" />
        ))}
      </div>
      <div className="studio-board-bg relative flex-1 overflow-hidden">
        <div className="absolute start-24 top-28 flex flex-col gap-3">
          <Skeleton className="h-4 w-48" />
          <div className="flex gap-5 rounded-[1.25rem] border border-line bg-card p-6">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="size-52 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
