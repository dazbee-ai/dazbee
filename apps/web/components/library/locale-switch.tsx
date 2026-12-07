'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { CaretDownIcon, CheckIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuRadio, MenuRadios } from '@/components/ui/menu.tsx'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { type Locale, LOCALE_NAMES, LOCALES } from '@/lib/i18n/index.ts'

/** Picks the UI language in a compact Studio pill menu; Arabic mirrors the whole UI. */
export function LocaleSwitch() {
  const locale = useLocale()
  const t = useMessages().language
  const router = useRouter()
  const [open, setOpen] = useState(false)

  function choose(next: Locale) {
    if (next === locale) return
    document.cookie = `locale=${next}; path=/; max-age=31536000; samesite=lax`
    router.refresh()
  }

  return (
    <Menu
      trigger={
        <button
          type="button"
          aria-label={`${t.label}: ${LOCALE_NAMES[locale]}`}
          data-testid="locale-switch"
          className="studio-ghost inline-flex h-9.5 cursor-pointer items-center gap-2 rounded-full border border-line bg-transparent px-4 text-[0.875rem] font-medium text-text hover:border-line-strong"
        >
          <span lang={locale}>{LOCALE_NAMES[locale]}</span>
          <CaretDownIcon size={13} aria-hidden className="shrink-0 text-muted" />
        </button>
      }
      open={open}
      onOpenChange={setOpen}
      label={t.label}
      place={{ side: 'bottom', align: 'end', sideOffset: 6, collisionPadding: 12 }}
      className="w-44"
    >
      <MenuRadios
        value={locale}
        label={t.label}
        onValueChange={(value) => {
          const next = LOCALES.find((l) => l === value)
          if (next) choose(next)
        }}
      >
        {LOCALES.map((each) => (
          <MenuRadio key={each} value={each} label={LOCALE_NAMES[each]}>
            <span lang={each}>{LOCALE_NAMES[each]}</span>
            <CheckIcon size={14} aria-hidden className="invisible ms-auto shrink-0 group-aria-checked:visible" />
          </MenuRadio>
        ))}
      </MenuRadios>
    </Menu>
  )
}
