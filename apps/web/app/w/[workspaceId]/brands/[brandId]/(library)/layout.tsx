// A brand's pages outside the editor and the board (Home, Projects, Designs, Templates, Brand kit)
// share one frame, so the sidebar stays as they change.
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'

import { LibraryFrame } from '@/components/library/library-shell.tsx'
import { brandWords } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { listBrands } from '@/lib/server/api.ts'

export default async function BrandLibraryLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
  children: ReactNode
}) {
  const { workspaceId, brandId } = await params
  const [t, brands] = await Promise.all([getMessages(), listBrands(workspaceId)])
  if (!brands.some((brand) => brand.id === brandId)) notFound()
  return (
    <LibraryFrame words={brandWords(t)} workspaceId={workspaceId} brandId={brandId}>
      {children}
    </LibraryFrame>
  )
}
