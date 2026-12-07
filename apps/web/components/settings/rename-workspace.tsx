'use client'

// The workspace's name field on Settings: Save turns on once the name differs from the saved one,
// and a tick says when it was saved.
import { useState } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { CheckIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function RenameWorkspace({
  name,
  saved,
  action,
}: {
  name: string
  saved: boolean
  action: (form: FormData) => Promise<void>
}) {
  const t = useMessages().settings
  const [value, setValue] = useState(name)
  const changed = value.trim() !== '' && value.trim() !== name
  return (
    <form action={action} className="mt-3.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          id="workspace-name"
          name="name"
          required
          maxLength={120}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-label={t.workspaceName}
          autoComplete="organization"
          className="h-11 min-w-0 flex-1 basis-56 rounded-full border border-line bg-bg px-4 text-[0.875rem] text-text outline-none hover:border-line-strong focus:border-[1.5px] focus:border-accent"
        />
        <Button type="submit" variant="primary" size="lg" disabled={!changed}>
          {t.save}
        </Button>
      </div>
      {saved && !changed && (
        <span role="status" className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
          <CheckIcon size={15} weight="bold" aria-hidden className="text-success" />
          {t.saved}
        </span>
      )}
    </form>
  )
}
