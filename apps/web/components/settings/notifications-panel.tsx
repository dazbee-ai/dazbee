'use client'

// Settings' Notifications panel (`mocks/15-settings`): persisted switches backed by
// `GET/PATCH /me/preferences` for AI completions, board comments, and workspace invites.
import { useState } from 'react'

import { NotificationPreferences } from '@dazbee/schema'

import { readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

type PrefKey = keyof NotificationPreferences

export function NotificationsPanel({ initial }: { initial: NotificationPreferences }) {
  const t = useMessages()
  const n = t.settings.notificationsPanel
  const [prefs, setPrefs] = useState<NotificationPreferences>(initial)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const toggle = async (key: PrefKey) => {
    const nextValue = !prefs[key]
    const prev = prefs
    setPrefs({ ...prefs, [key]: nextValue })
    setStatus('saving')
    try {
      const response = await fetch('/me/preferences', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ [key]: nextValue }),
      })
      const saved = NotificationPreferences.parse(await readJson(response))
      setPrefs(saved)
      setStatus('saved')
    } catch {
      setPrefs(prev)
      setStatus('error')
    }
  }

  const rows: { key: PrefKey; title: string; line: string }[] = [
    { key: 'aiDone', title: n.aiDoneTitle, line: n.aiDoneLine },
    { key: 'comments', title: n.commentsTitle, line: n.commentsLine },
    { key: 'invites', title: n.invitesTitle, line: n.invitesLine },
  ]

  return (
    <section
      aria-labelledby="notifications-panel-title"
      data-testid="notifications-panel"
      className="flex flex-col gap-[14px] rounded-[16px] border border-line bg-bg p-[20px] shadow-panel"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-[2px]">
          <h2 id="notifications-panel-title" className="text-[16px] font-semibold tracking-[-0.015em] text-text">
            {n.title}
          </h2>
          <p className="text-[13px] text-muted">{n.lead}</p>
        </div>
        {status === 'saving' && <span className="font-mono text-[11px] text-muted">{n.saving}</span>}
        {status === 'saved' && <span className="font-mono text-[11px] text-success">{n.saved}</span>}
      </div>

      <div className="flex flex-col divide-y divide-line">
        {rows.map((row) => {
          const checked = prefs[row.key]
          return (
            <div key={row.key} className="flex items-center justify-between gap-4 py-[12px] first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-text">{row.title}</p>
                <p className="text-[12.5px] text-muted">{row.line}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={row.title}
                data-testid={`pref-${row.key}`}
                onClick={() => void toggle(row.key)}
                className={cn(
                  'relative h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full transition-colors duration-150',
                  checked ? 'bg-accent-solid' : 'bg-line-strong',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'absolute top-[3px] size-[16px] rounded-full bg-on-accent transition-transform duration-150',
                    checked ? 'inset-s-[19px]' : 'inset-s-[3px]',
                  )}
                />
              </button>
            </div>
          )
        })}
      </div>

      {status === 'error' && (
        <p role="alert" className="text-[12px] text-danger">
          {n.failed}
        </p>
      )}
    </section>
  )
}
