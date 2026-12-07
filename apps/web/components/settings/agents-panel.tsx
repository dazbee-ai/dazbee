'use client'

// Settings → Workspace's Agents card: each access shows its lightning tile, client name, brands and
// Edit / View only as read-only text, mono dates, and a bordered End access pill. Below, Connect an
// agent lists the MCP server address and Claude Code command with inline Copy controls.
import { useEffect, useRef, useState, useTransition } from 'react'

import type { AgentAccessSummary, BrandSummary } from '@dazbee/schema'

import { endAgentAccess } from '@/app/w/[workspaceId]/(account)/settings/actions.ts'
import { CopyIcon, FlashIcon } from '@/components/ui/icons.tsx'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { brandsLabel } from './brands-choice.tsx'
import { ConfirmMenu } from './confirm-menu.tsx'
import { shownName } from './connect-agent.tsx'
import { Note } from './note.tsx'

/** The client's name set apart inside a sentence, so a name written right to left can't reorder the words around it. */
const isolated = (name: string) => `⁨${shownName(name)}⁩`

/** How long "Copied" shows once a value is copied. */
const COPIED_MS = 3000

/** The Claude Code command that connects it to the MCP server at `address`. */
const claudeCodeCommand = (address: string) => `claude mcp add --transport http dazbee ${address}`

export function AgentsPanel({
  workspaceId,
  accesses,
  brands,
  address,
}: {
  workspaceId: string
  accesses: AgentAccessSummary[]
  brands: BrandSummary[]
  address: string | null
}) {
  const a = useMessages().settings.agents
  const [refusal, setRefusal] = useState<string | null>(null)
  const countLabel = accesses.length === 1 ? a.countOne : format(a.countMany, { n: accesses.length })

  return (
    <section
      aria-labelledby="agents-title"
      data-testid="agents"
      className="rounded-[1.25rem] border border-line bg-card p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="agents-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {a.title}
        </h2>
        {accesses.length > 0 && <span className="font-mono text-[0.75rem] text-muted tabular-nums">{countLabel}</span>}
      </div>
      {refusal && <Note refused text={refusal} />}
      {accesses.length > 0 ? (
        <ul aria-labelledby="agents-title" className="mt-1 flex flex-col divide-y divide-line">
          {accesses.map((access) => (
            <AccessRow
              key={access.id}
              workspaceId={workspaceId}
              access={access}
              brands={brands}
              onAct={() => setRefusal(null)}
              onRefused={(error) => setRefusal(format(a.refused, { client: isolated(access.clientName), error }))}
            />
          ))}
        </ul>
      ) : (
        <p data-testid="agents-none" className="mt-2 text-[0.875rem] text-muted">
          {a.none}
        </p>
      )}
      {address && <ConnectAgent address={address} hasAccesses={accesses.length > 0} />}
    </section>
  )
}

function AccessRow({
  workspaceId,
  access,
  brands,
  onAct,
  onRefused,
}: {
  workspaceId: string
  access: AgentAccessSummary
  brands: BrandSummary[]
  onAct: () => void
  onRefused: (error: string) => void
}) {
  const s = useMessages().settings
  const a = s.agents
  const locale = useLocale()
  const [busy, startTransition] = useTransition()
  // In UTC, so the server and the browser draw the same date.
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
  const name = shownName(access.clientName)
  const label = format(a.endFor, { client: isolated(access.clientName) })

  function end() {
    onAct()
    startTransition(async () => {
      const error = await endAgentAccess(workspaceId, access.id)
      if (error) onRefused(error)
    })
  }

  return (
    <li data-access={access.id} aria-busy={busy || undefined} className="flex flex-wrap items-center gap-3 py-3.5">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[0.625rem] bg-surface text-text">
        <FlashIcon size={16} />
      </span>
      <span className="flex min-w-0 flex-1 basis-52 flex-col leading-snug">
        <span title={name} className="truncate text-[0.875rem] font-medium text-text">
          <bdi data-testid="agent-client">{name}</bdi>
        </span>
        <span className="text-[0.8125rem] text-muted [overflow-wrap:anywhere]">
          {brandsLabel(access.brandIds, brands, s.brands)} · {access.writes ? a.edit : a.view}
        </span>
        <span className="mt-0.5 font-mono text-[0.6875rem] text-muted">
          <time dateTime={access.createdAt}>{format(a.given, { date: date(access.createdAt) })}</time> ·{' '}
          {access.lastUsedAt ? (
            <time dateTime={access.lastUsedAt}>{format(a.lastUsed, { date: date(access.lastUsedAt) })}</time>
          ) : (
            a.notUsed
          )}
        </span>
      </span>
      <ConfirmMenu
        trigger={
          <button
            type="button"
            disabled={busy}
            aria-label={label}
            className="studio-ghost inline-flex h-8.5 shrink-0 cursor-pointer items-center rounded-full border border-line px-3.5 text-[0.8125rem] font-medium text-text hover:border-line-strong hover:text-danger disabled:opacity-50"
          >
            {a.end}
          </button>
        }
        label={label}
        question={format(a.endConfirm, { client: isolated(access.clientName) })}
        confirm={a.end}
        cancel={a.cancel}
        danger
        onConfirm={end}
      />
    </li>
  )
}

function ConnectAgent({ address, hasAccesses }: { address: string; hasAccesses: boolean }) {
  const a = useMessages().settings.agents
  return (
    <div className={hasAccesses ? 'mt-3 border-t border-line pt-4' : 'mt-5'}>
      <h3 className="text-[0.875rem] font-semibold text-text">{a.connectTitle}</h3>
      <div className="mt-2.5 flex flex-col gap-2">
        <CopyRow id="mcp-address" label={a.address} value={address} copyLabel={a.copyAddress} />
        <CopyRow id="mcp-command" label={a.claudeCode} value={claudeCodeCommand(address)} copyLabel={a.copyCommand} />
      </div>
      <p className="mt-2.5 text-[0.78125rem] text-muted">{a.connector}</p>
    </div>
  )
}

function CopyRow({ id, label, value, copyLabel }: { id: string; label: string; value: string; copyLabel: string }) {
  const a = useMessages().settings.agents
  const field = useRef<HTMLInputElement>(null)
  const [copiedAt, setCopiedAt] = useState(0)

  useEffect(() => {
    if (!copiedAt) return
    const timer = setTimeout(() => setCopiedAt(0), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copiedAt])

  function copy() {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(value))
      .then(
        () => setCopiedAt(Date.now()),
        () => field.current?.select(),
      )
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[0.75rem] border border-line bg-bg px-3.5 py-2.5">
      <label htmlFor={id} className="w-28 shrink-0 text-[0.8125rem] text-muted">
        {label}
      </label>
      <input
        ref={field}
        id={id}
        readOnly
        dir="ltr"
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="min-w-0 flex-1 basis-52 bg-transparent font-mono text-[0.75rem] text-text outline-none"
      />
      <button
        type="button"
        onClick={copy}
        aria-label={copyLabel}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-row px-1.5 py-0.5 text-[0.8125rem] font-medium text-text hover:underline"
      >
        <CopyIcon size={14} aria-hidden className="shrink-0 text-muted" />
        <span>{copiedAt > 0 ? a.copied : a.copy}</span>
      </button>
    </div>
  )
}
