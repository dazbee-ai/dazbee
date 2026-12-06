'use client'

// Settings → Members card: workspace title + people count, rows with hairline dividers, crisp circular
// avatars, "(you)" suffix, Every brand text or BrandsMenu pill, Role pill dropdown, and "⋯" overflow
// menu (Make Admin, Hand over Owner, Remove).
import { useState, useTransition } from 'react'

import {
  type BrandSummary,
  INVITE_ROLES,
  type InviteRole,
  type MemberBrands,
  type MemberRole,
  type WorkspaceMember,
} from '@dazbee/schema'

import { changeBrands, changeRole, handOver, remove } from '@/app/w/[workspaceId]/(account)/settings/actions.ts'
import { CaretDownIcon, CheckIcon, DotsThreeIcon, StarIcon, TrashIcon, UserIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem, MenuRadio, MenuRadios } from '@/components/ui/menu.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { asksBeforeRole, canLimit, type RowControls, rowControls } from '@/lib/settings-rights.ts'

import { brandsLabel, BrandsMenu } from './brands-choice.tsx'
import { ConfirmRows } from './confirm-menu.tsx'
import { Note } from './note.tsx'

type MemberChange = () => Promise<string | null>

const nameOf = (member: WorkspaceMember) => member.name || member.email

export function MembersPanel({
  workspaceId,
  workspaceName,
  members,
  brands,
  viewerId,
  viewerRole,
  viewerLimited,
}: {
  workspaceId: string
  workspaceName: string
  members: WorkspaceMember[]
  brands: BrandSummary[]
  viewerId: string
  viewerRole: MemberRole
  viewerLimited: boolean
}) {
  const s = useMessages().settings
  const [refusal, setRefusal] = useState<string | null>(null)
  const countLabel = members.length === 1 ? s.peopleCountOne : format(s.peopleCountMany, { n: members.length })

  return (
    <section
      aria-labelledby="members-title"
      data-testid="members"
      className="rounded-[1.25rem] border border-line bg-card p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="members-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {workspaceName}
        </h2>
        <span className="font-mono text-[0.75rem] text-muted tabular-nums">{countLabel}</span>
      </div>
      {refusal && <Note refused text={refusal} />}
      <ul aria-labelledby="members-title" className="mt-2 flex flex-col divide-y divide-line">
        {members.map((member) => {
          const isYou = member.id === viewerId
          return (
            <MemberRow
              key={member.id}
              workspaceId={workspaceId}
              member={member}
              isYou={isYou}
              brands={brands}
              viewerRole={viewerRole}
              viewerLimited={viewerLimited}
              controls={rowControls(viewerRole, member.role, isYou)}
              onAct={() => setRefusal(null)}
              onRefused={(error) => setRefusal(format(s.member.refused, { name: nameOf(member), error }))}
            />
          )
        })}
      </ul>
    </section>
  )
}

function MemberRow({
  workspaceId,
  member,
  isYou,
  brands,
  viewerRole,
  viewerLimited,
  controls,
  onAct,
  onRefused,
}: {
  workspaceId: string
  member: WorkspaceMember
  isYou: boolean
  brands: BrandSummary[]
  viewerRole: MemberRole
  viewerLimited: boolean
  controls: RowControls
  onAct: () => void
  onRefused: (error: string) => void
}) {
  const s = useMessages().settings
  const name = nameOf(member)
  const [busy, startTransition] = useTransition()

  function act(change: MemberChange) {
    onAct()
    startTransition(async () => {
      const error = await change()
      if (error) onRefused(error)
    })
  }

  const avatarTone = isYou
    ? 'bg-accent text-on-accent border-text'
    : member.role === 'admin'
      ? 'bg-text text-bg border-text'
      : 'bg-surface text-text border-text'

  const hasMore = controls.remove || controls.handOver || controls.role

  return (
    <li
      data-member={member.email}
      aria-busy={busy || undefined}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3.5 first:pt-3 last:pb-0"
    >
      <span className="flex min-w-0 flex-1 basis-52 items-center gap-3">
        <span
          aria-hidden
          className={cn(
            'grid size-9 shrink-0 place-items-center rounded-full border text-[0.75rem] font-semibold',
            avatarTone,
          )}
        >
          {initialsOf(name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-snug">
          <span title={name} className="truncate text-[0.875rem] font-medium text-text">
            {name}
            {isYou && <span className="ms-1 font-normal text-muted">{s.youSuffix}</span>}
          </span>
          {member.name && (
            <span title={member.email} className="truncate text-[0.8125rem] text-muted">
              {member.email}
            </span>
          )}
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-2">
        {controls.brands ? (
          <BrandsMenu
            brands={brands}
            brandIds={member.brandIds}
            name={name}
            busy={busy}
            onSave={(brandIds) => act(() => changeBrands(workspaceId, member.id, brandIds))}
          />
        ) : !canLimit(member.role) ? (
          <span className="px-1.5 text-[0.8125rem] text-muted">{s.everyBrand}</span>
        ) : (
          !(viewerLimited && member.brandIds?.length === 0) && (
            <span data-testid="member-brands" className="max-w-52 truncate px-1.5 text-[0.8125rem] text-muted">
              {brandsLabel(member.brandIds, brands, s.brands)}
            </span>
          )
        )}

        {controls.role ? (
          <RoleMenu
            role={member.role}
            brandIds={member.brandIds}
            name={name}
            busy={busy}
            onPick={(role) => act(() => changeRole(workspaceId, member.id, role))}
          />
        ) : (
          <span className="inline-flex h-8.5 items-center rounded-full border border-line px-3.5 text-[0.8125rem] font-medium text-text">
            {s.roles[member.role]}
          </span>
        )}

        {hasMore && (
          <MemberMoreMenu
            member={member}
            name={name}
            viewerRole={viewerRole}
            controls={controls}
            busy={busy}
            onMakeAdmin={() => act(() => changeRole(workspaceId, member.id, 'admin'))}
            onHandOver={() => act(() => handOver(workspaceId, member.id))}
            onRemove={() => act(() => remove(workspaceId, member.id))}
          />
        )}
      </span>
    </li>
  )
}

function RoleMenu({
  role,
  brandIds,
  name,
  busy,
  onPick,
}: {
  role: MemberRole
  brandIds: MemberBrands
  name: string
  busy: boolean
  onPick: (role: InviteRole) => void
}) {
  const s = useMessages().settings
  const m = s.member
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState<InviteRole | null>(null)
  const label = format(m.roleOf, { name })
  const asks = (each: InviteRole) => each !== role && asksBeforeRole(brandIds, each)

  return (
    <Menu
      trigger={
        <button
          type="button"
          disabled={busy}
          aria-label={`${label}: ${s.roles[role]}`}
          className="studio-ghost inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-transparent px-3.5 text-[0.8125rem] font-medium text-text hover:border-line-strong disabled:opacity-50"
        >
          <span>{s.roles[role]}</span>
          <CaretDownIcon size={12} aria-hidden className="shrink-0 text-muted" />
        </button>
      }
      open={open}
      onOpenChange={(opening) => {
        setAsking(null)
        setOpen(opening)
      }}
      label={label}
      place={{ side: 'bottom', align: 'end', sideOffset: 6, collisionPadding: 12 }}
      className={asking ? 'w-72' : 'w-44'}
    >
      {asking ? (
        <ConfirmRows
          question={format(m.makeAdminConfirm, { name })}
          confirm={m.makeAdmin}
          cancel={m.cancel}
          focus
          onConfirm={() => onPick(asking)}
        />
      ) : (
        <MenuRadios
          value={role}
          label={label}
          onValueChange={(picked) => {
            const next = INVITE_ROLES.find((each) => each === picked)
            if (!next || next === role) return
            if (asks(next)) setAsking(next)
            else onPick(next)
          }}
        >
          {INVITE_ROLES.map((each) => (
            <MenuRadio key={each} value={each} label={s.roles[each]} stayOpen={asks(each)} data-role={each}>
              {s.roles[each]}
              <CheckIcon size={14} aria-hidden className="invisible shrink-0 group-aria-checked:visible" />
            </MenuRadio>
          ))}
        </MenuRadios>
      )}
    </Menu>
  )
}

type ConfirmAction = 'makeAdmin' | 'handOver' | 'remove' | null

function MemberMoreMenu({
  member,
  name,
  viewerRole,
  controls,
  busy,
  onMakeAdmin,
  onHandOver,
  onRemove,
}: {
  member: WorkspaceMember
  name: string
  viewerRole: MemberRole
  controls: RowControls
  busy: boolean
  onMakeAdmin: () => void
  onHandOver: () => void
  onRemove: () => void
}) {
  const m = useMessages().settings.member
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState<ConfirmAction>(null)
  const label = format(m.moreFor, { name })
  const showMakeAdmin = controls.role && member.role !== 'admin'
  const showHandOver = viewerRole === 'owner'
  const needsAdminConfirm = asksBeforeRole(member.brandIds, 'admin')

  return (
    <Menu
      trigger={
        <button
          type="button"
          disabled={busy}
          aria-label={label}
          data-testid="member-more"
          className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text disabled:opacity-50"
        >
          <DotsThreeIcon size={16} aria-hidden />
        </button>
      }
      open={open}
      onOpenChange={(opening) => {
        setConfirming(null)
        setOpen(opening)
      }}
      label={label}
      place={{ side: 'bottom', align: 'end', sideOffset: 6, collisionPadding: 12 }}
      className={confirming ? 'w-72' : 'w-56'}
    >
      {confirming === 'makeAdmin' ? (
        <ConfirmRows
          question={format(m.makeAdminConfirm, { name })}
          confirm={m.makeAdmin}
          cancel={m.cancel}
          focus
          onConfirm={onMakeAdmin}
        />
      ) : confirming === 'handOver' ? (
        <ConfirmRows
          question={format(m.handOverConfirm, { name })}
          confirm={m.handOver}
          cancel={m.cancel}
          focus
          onConfirm={onHandOver}
        />
      ) : confirming === 'remove' ? (
        <ConfirmRows
          question={format(m.removeConfirm, { name })}
          confirm={m.remove}
          cancel={m.cancel}
          danger
          focus
          onConfirm={onRemove}
        />
      ) : (
        <>
          {showMakeAdmin && (
            <MenuItem
              label={m.makeAdmin}
              keepOpen={needsAdminConfirm}
              className="justify-start gap-2.5"
              onSelect={() => {
                if (needsAdminConfirm) setConfirming('makeAdmin')
                else onMakeAdmin()
              }}
            >
              <UserIcon size={15} aria-hidden className="shrink-0" />
              <span>{m.makeAdmin}</span>
            </MenuItem>
          )}
          {showHandOver && (
            <MenuItem
              label={m.handOver}
              why={controls.handOver ? null : m.handOverAdminOnly}
              keepOpen
              className="justify-start gap-2.5"
              onSelect={() => setConfirming('handOver')}
            >
              <StarIcon size={15} aria-hidden className="shrink-0" />
              <span>{m.handOver}</span>
            </MenuItem>
          )}
          {(showMakeAdmin || showHandOver) && controls.remove && <MenuDivider />}
          {controls.remove && (
            <MenuItem
              label={m.remove}
              danger
              keepOpen
              className="justify-start gap-2.5"
              onSelect={() => setConfirming('remove')}
            >
              <TrashIcon size={15} aria-hidden className="shrink-0" />
              <span>{m.remove}</span>
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  )
}
