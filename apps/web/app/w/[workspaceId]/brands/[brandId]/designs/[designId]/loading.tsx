// While the design page loads on the server: the grey stand-ins and the opening pill, as the editor shows them until
// the design is ready.
import { OpeningSkeleton } from '@/components/editor/opening-state.tsx'

export default function DesignLoading() {
  return (
    <div className="studio-board-bg relative h-dvh overflow-hidden bg-bg">
      <OpeningSkeleton />
    </div>
  )
}
