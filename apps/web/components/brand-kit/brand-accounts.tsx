'use client'

// The brand's accounts on the Brand kit page, under the website: its Instagram, Facebook page and LinkedIn as the scan
// found them from the site's own links, or as the person corrected them. Each opens in place to be corrected, or
// marked as not the brand's; one the scan missed can be added. A correction starts a Refresh. A Reviewer sees them.
import { useState } from 'react'

import {
  BRAND_ACCOUNT_KINDS,
  type BrandAccount,
  type BrandAccountKind,
  type BrandAccounts as Accounts,
} from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { PencilSimpleIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON, FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** The account the brand has of a kind: the person's correction when there is one, else what the scan found. */
function accountOf(accounts: Accounts | null, kind: BrandAccountKind): BrandAccount | null {
  if (!accounts) return null
  const corrected = accounts.corrected[kind]
  return corrected === undefined ? accounts.found[kind] : corrected
}

/** An account as people name it: its name, else its handle from the link's path. */
function accountName(kind: BrandAccountKind, account: BrandAccount): string {
  if (account.name) return account.name
  try {
    const path = new URL(account.link).pathname.split('/').filter(Boolean)
    const handle = (kind === 'linkedin' ? path.at(-1) : path[0]) ?? account.link
    return kind === 'instagram' ? `@${handle}` : handle
  } catch {
    return account.link
  }
}

export function BrandAccounts({
  accounts,
  correct,
}: {
  accounts: Accounts | null
  /** Stores a correction and starts a Refresh; left out for a member who may only view them. */
  correct?: ((kind: BrandAccountKind, link: string | null) => Promise<string | null>) | undefined
}) {
  const t = useMessages().library.kitPage.accounts
  const [open, setOpen] = useState<BrandAccountKind | null>(null)
  const shown = BRAND_ACCOUNT_KINDS.filter((kind) => correct || accountOf(accounts, kind))
  if (shown.length === 0) return null
  return (
    <div className="flex flex-col gap-2 border-t border-line px-5 py-3" data-testid="brand-accounts">
      <ul aria-label={t.label} className="flex flex-wrap items-center gap-1.5">
        {shown.map((kind) => {
          const account = accountOf(accounts, kind)
          if (!account)
            return correct ? (
              <li key={kind}>
                <button
                  type="button"
                  aria-expanded={open === kind}
                  onClick={() => setOpen(open === kind ? null : kind)}
                  className={cn(DASHED_BUTTON, 'h-8 rounded-full px-3 text-small')}
                >
                  <PlusIcon size={13} aria-hidden />
                  {format(t.add, { kind: t.kinds[kind] })}
                </button>
              </li>
            ) : null
          return (
            <li
              key={kind}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-bg ps-3 pe-1 text-small"
            >
              <span className="text-muted">{t.kinds[kind]}</span>
              <a
                href={account.link}
                target="_blank"
                rel="noreferrer noopener"
                className="max-w-48 truncate font-medium text-text hover:underline"
              >
                {accountName(kind, account)}
              </a>
              {correct ? (
                <Tooltip label={format(t.edit, { kind: t.kinds[kind] })}>
                  <button
                    type="button"
                    aria-label={format(t.edit, { kind: t.kinds[kind] })}
                    aria-expanded={open === kind}
                    onClick={() => setOpen(open === kind ? null : kind)}
                    className={cn(
                      'grid size-6 cursor-pointer place-items-center rounded-full text-subtle hover:bg-hover hover:text-text',
                      FOCUS_RING,
                    )}
                  >
                    <PencilSimpleIcon size={12} aria-hidden />
                  </button>
                </Tooltip>
              ) : (
                <span className="w-2" />
              )}
            </li>
          )
        })}
      </ul>
      {correct && open && (
        <CorrectAccount
          key={open}
          kind={open}
          account={accountOf(accounts, open)}
          correct={correct}
          onDone={() => setOpen(null)}
        />
      )}
    </div>
  )
}

/** One account opened in place: its link to correct, Not ours, and Save, which starts a Refresh. */
function CorrectAccount({
  kind,
  account,
  correct,
  onDone,
}: {
  kind: BrandAccountKind
  account: BrandAccount | null
  correct: (kind: BrandAccountKind, link: string | null) => Promise<string | null>
  onDone: () => void
}) {
  const t = useMessages().library.kitPage.accounts
  const [link, setLink] = useState(account?.link ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const send = async (value: string | null) => {
    setSaving(true)
    const reason = await correct(kind, value)
    setSaving(false)
    if (reason) setError(reason)
    else onDone()
  }
  return (
    <form
      className="rise flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (link.trim()) void send(link.trim())
      }}
    >
      <Field
        autoFocus
        name={`account-${kind}`}
        aria-label={format(t.linkLabel, { kind: t.kinds[kind] })}
        inputMode="url"
        maxLength={2048}
        value={link}
        onChange={(e) => setLink(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onDone()}
        className="h-9 min-w-0 flex-1 text-small sm:max-w-96"
      />
      <Button type="submit" variant="secondary" disabled={saving || !link.trim()}>
        {t.save}
      </Button>
      {account && (
        <Button variant="ghost" disabled={saving} onClick={() => void send(null)}>
          {t.none}
        </Button>
      )}
      <Button variant="ghost" onClick={onDone}>
        {t.cancel}
      </Button>
      {error && (
        <p role="alert" className="w-full text-tiny text-danger">
          {error}
        </p>
      )}
    </form>
  )
}
