'use client'

// The account menu, as the mocks draw it: who is signed in, Settings (naming the brand it is opened
// on, which Settings' Invite starts at), and Sign out while there is a session to end. It opens from
// the person at the bottom of the sidebar, or from the avatar at the editor's top end, in the one
// menu every menu is built on; in the editor its menu stands over the edit panel, so Esc closes it
// first and never clears the selection.
import { usePathname, useRouter } from 'next/navigation'
import { type ReactElement, useRef, useState } from 'react'

import { Avatar } from '@/components/ui/avatar.tsx'
import { GearSixIcon, SignOutIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem, type MenuPlace } from '@/components/ui/menu.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { Messages } from '@/lib/i18n/index.ts'

/** A row of the account menu: what it is, its words, and the page it opens. */
export interface AccountRow {
  key: 'settings' | 'signOut'
  label: string
  href?: string
}

/**
 * What the open menu holds: Settings (preserving the active brand and return path), and Sign out
 * while there is a session to end.
 */
export function accountRows(
  t: Messages,
  {
    workspaceId,
    brandId,
    from,
    signedIn,
  }: {
    workspaceId: string
    brandId?: string | undefined
    brandName?: string | undefined
    from?: string | undefined
    signedIn: boolean
  },
): AccountRow[] {
  const settings = workspacePath(workspaceId, 'settings')
  const params = new URLSearchParams()
  if (brandId) params.set('brand', brandId)
  if (from && from.startsWith('/w/') && !from.startsWith(settings)) params.set('from', from)
  const query = params.toString()
  const rows: AccountRow[] = [
    {
      key: 'settings',
      label: t.account.settings,
      href: query ? `${settings}?${query}` : settings,
    },
  ]
  if (signedIn) rows.push({ key: 'signOut', label: t.signIn.signOut })
  return rows
}

export function AccountMenu({
  workspaceId,
  brandId,
  brandName,
  name,
  email,
  signedIn,
  trigger,
  place = { side: 'bottom', align: 'end', sideOffset: 8 },
}: {
  /** The workspace whose Settings the menu opens. */
  workspaceId: string
  /** The brand whose page it is on, which Settings' Invite starts at. */
  brandId?: string | undefined
  /** That brand's name, which the Settings row names. */
  brandName?: string | undefined
  /** The person's name, shown as the avatar's initials and over the rows. */
  name: string
  /** The person's email, shown under their name over the rows. */
  email?: string | undefined
  /** Whether there is a session to end, so Sign out shows (#58). */
  signedIn: boolean
  /** The button it opens from; left out, the person's avatar. */
  trigger?: ReactElement
  place?: MenuPlace
}) {
  const t = useMessages()
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const signOut = useRef<HTMLFormElement>(null)
  const rows = accountRows(t, { workspaceId, brandId, brandName, from: pathname, signedIn })
  return (
    <>
      <Menu
        open={open}
        onOpenChange={setOpen}
        label={t.account.open}
        testId="account"
        place={place}
        className="w-56"
        trigger={
          trigger ?? (
            <button
              type="button"
              aria-label={t.account.open}
              data-testid="account-open"
              className="cursor-pointer rounded-full transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:scale-105"
            >
              <Avatar name={name} size="lg" />
            </button>
          )
        }
      >
        <div className="flex min-w-0 flex-col px-2.5 pt-2 pb-1.5 leading-[1.3]">
          <span className="truncate font-semibold">{name}</span>
          {email && email !== name && <span className="truncate text-label text-muted">{email}</span>}
        </div>
        {rows.map((row) => (
          <AccountMenuRow
            key={row.key}
            row={row}
            onSelect={() => (row.href ? router.push(row.href) : signOut.current?.requestSubmit())}
          />
        ))}
      </Menu>
      {signedIn && <form ref={signOut} action="/logout" method="post" hidden />}
    </>
  )
}

/** A row of the account menu after a hairline: its icon, then its words. */
function AccountMenuRow({ row, onSelect }: { row: AccountRow; onSelect: () => void }) {
  const Icon = row.key === 'settings' ? GearSixIcon : SignOutIcon
  return (
    <>
      <MenuDivider />
      <MenuItem
        label={row.label}
        testId={row.key === 'settings' ? 'settings-link' : 'sign-out'}
        onSelect={onSelect}
        className="justify-start"
      >
        <Icon aria-hidden className="size-3.75 shrink-0 rtl:-scale-x-100" />
        <span className="truncate">{row.label}</span>
      </MenuItem>
    </>
  )
}
