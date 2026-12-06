// The workspace's Brands page sits in the frame; Settings draws its own, so it can keep a brand's
// sidebar when opened from one.
import type { ReactNode } from 'react'

import { LibraryFrame } from '@/components/library/library-shell.tsx'
import { brandWords } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'

export default async function WorkspaceLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string }>
  children: ReactNode
}) {
  const [{ workspaceId }, t] = await Promise.all([params, getMessages()])
  return (
    <LibraryFrame words={brandWords(t)} workspaceId={workspaceId}>
      {children}
    </LibraryFrame>
  )
}
