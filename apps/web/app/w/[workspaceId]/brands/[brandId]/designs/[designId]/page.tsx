import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'

import { AccountMenu } from '@/components/library/account-menu.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { brandWords } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { findDesign, getAccess, getMe, listProjects } from '@/lib/server/api.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canChangeTemplate } from '@/lib/settings-rights.ts'

import { EditorStage } from './stage.tsx'

export const metadata = { title: 'Dazbee editor' }

export default async function EditPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string; designId: string }>
  searchParams: Promise<{ takes?: string }>
}) {
  const { workspaceId, brandId, designId } = await params
  const { takes } = await searchParams
  // Ids are lower case, so a link typed or pasted in upper case opens the same design.
  if (
    workspaceId !== workspaceId.toLowerCase() ||
    brandId !== brandId.toLowerCase() ||
    designId !== designId.toLowerCase()
  )
    redirect(brandPath(workspaceId.toLowerCase(), brandId.toLowerCase(), 'designs', designId.toLowerCase()))
  const [found, me, t, jar, { role, limited }] = await Promise.all([
    findDesign(workspaceId, brandId, designId),
    getMe(),
    getMessages(),
    cookies(),
    getAccess(workspaceId),
  ])
  if (!found) notFound()

  let projectName: string | null = null
  if (found.design.projectId) {
    try {
      const projects = await listProjects(workspaceId, brandId, 'all')
      projectName = projects.find((item) => item.id === found.design.projectId)?.name ?? null
    } catch {
      projectName = null
    }
  }
  const parsedTakes = takes ? Number.parseInt(takes, 10) : NaN
  const sourceTakeCount = Number.isInteger(parsedTakes) && parsedTakes > 0 ? parsedTakes : null

  return (
    <EditorStage
      designId={found.design.id}
      designName={found.design.name}
      member={found.design.member}
      brandId={found.brand.id}
      brandName={found.brand.name}
      projectId={found.design.projectId ?? null}
      projectName={projectName}
      sourceBoardId={found.design.sourceBoardId ?? null}
      sourceTakeCount={sourceTakeCount}
      everyBrand={brandWords(t).all}
      forEveryBrand={canChangeTemplate(role, limited, 'workspace')}
      syncUrl={process.env.SYNC_URL ?? 'ws://localhost:1234'}
      account={
        <AccountMenu
          workspaceId={workspaceId}
          brandId={found.brand.id}
          brandName={found.brand.name}
          name={me.name || me.email}
          email={me.email}
          signedIn={jar.has(SESSION_COOKIE)}
        />
      }
    />
  )
}
