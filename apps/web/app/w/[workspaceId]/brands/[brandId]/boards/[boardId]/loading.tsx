// Lightweight loading shimmer while the Board page resolves server data.
export default function BoardLoading() {
  return (
    <div className="flex h-dvh w-full bg-bg">
      <div className="hidden w-[84px] shrink-0 border-e border-line bg-side md:block" />
      <div className="canvas-dots relative flex-1 animate-pulse" />
    </div>
  )
}
