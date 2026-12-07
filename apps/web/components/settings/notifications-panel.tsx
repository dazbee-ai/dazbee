'use client'

// Settings → Notifications: shows only the Invites switch, saving through PATCH /me/preferences.
import { useRef, useState } from 'react'

import { NotificationPreferences } from '@dazbee/schema'

import { readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function NotificationsPanel({ initial }: { initial: NotificationPreferences }) {
  const n = useMessages().settings.notificationsPanel
  const [invites, setInvites] = useState(initial.invites)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const seqRef = useRef(0)

  const toggleInvites = async () => {
    if (status === 'saving') return
    const seq = ++seqRef.current
    const nextValue = !invites
    const prev = invites
    setInvites(nextValue)
    setStatus('saving')
    try {
      const response = await fetch('/me/preferences', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ invites: nextValue }),
      })
      const saved = NotificationPreferences.parse(await readJson(response))
      if (seq !== seqRef.current) return
      setInvites(saved.invites)
      setStatus('saved')
    } catch {
      if (seq !== seqRef.current) return
      setInvites(prev)
      setStatus('error')
    }
  }

  return (
    <section
      aria-labelledby="notifications-panel-title"
      data-testid="notifications-panel"
      className="rounded-[1.25rem] border border-line bg-card p-5"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="notifications-panel-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {n.title}
        </h2>
        {status === 'saving' && <span className="font-mono text-[0.6875rem] text-muted">{n.saving}</span>}
        {status === 'saved' && <span className="font-mono text-[0.6875rem] text-success">{n.saved}</span>}
      </div>

      <div className="mt-1 flex items-center justify-between gap-4 pt-3.5">
        <span className="text-[0.875rem] text-text">{n.invitesTitle}</span>
        <button
          type="button"
          role="switch"
          aria-checked={invites}
          aria-label={n.invitesTitle}
          disabled={status === 'saving'}
          data-testid="pref-invites"
          onClick={() => void toggleInvites()}
          className={cn(
            'relative h-6 w-10.5 shrink-0 cursor-pointer rounded-full transition-colors duration-[var(--chrome-fast)] disabled:cursor-default disabled:opacity-60',
            invites ? 'bg-accent-solid' : 'bg-line-strong',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'absolute top-0.75 size-4.5 rounded-full bg-on-accent transition-[inset-inline-start] duration-[var(--chrome-fast)]',
              invites ? 'inset-s-5.25' : 'inset-s-0.75',
            )}
          />
        </button>
      </div>

      {status === 'error' && (
        <p role="alert" className="mt-2.5 text-[0.8125rem] text-danger">
          {n.failed}
        </p>
      )}
    </section>
  )
}
