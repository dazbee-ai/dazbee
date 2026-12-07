'use client'

// While the editor page reads the design: the editor's own chrome with its opening stand-ins, so a design clicked in
// the library opens at once and the page arriving fills in the same layout.
import { useParams } from 'next/navigation'
import { useState } from 'react'

import { LayersSkeleton, OpeningSkeleton } from '@/components/editor/opening-state.tsx'
import { EditorShell } from '@/components/editor/shell.tsx'
import type { ChromeInsets } from '@/components/editor/stage-insets.ts'
import { valueStore } from '@/lib/editor/value-store.ts'

export default function EditorLoading() {
  const { workspaceId, brandId } = useParams<{ workspaceId: string; brandId: string }>()
  const [status] = useState(() => valueStore('Starting'))
  const [insets, setInsets] = useState<ChromeInsets | null>(null)
  return (
    <EditorShell
      workspaceId={workspaceId}
      brandId={brandId}
      brandName=""
      designName=""
      status={status}
      fitted={false}
      onInsets={setInsets}
      flyouts={{ layers: <LayersSkeleton /> }}
    >
      <OpeningSkeleton status={status} insets={insets} />
    </EditorShell>
  )
}
