'use client'

import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { type ThemePick, THEMES } from '@/lib/theme.ts'
import { useThemePick } from '@/lib/theme-pick.tsx'

declare global {
  interface Window {
    __applyTheme?: () => void
  }
}

function applyThemePick(next: ThemePick, setPick: (value: ThemePick) => void) {
  document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`
  setPick(next)
  if (next === 'system') delete document.documentElement.dataset.theme
  window.__applyTheme?.()
}

/** System, light or dark in a compact Studio segmented track; only the tokens change. */
export function ThemeSwitch() {
  const t = useMessages().theme
  const [pick, setPick] = useThemePick()

  const labels: Record<ThemePick, string> = {
    system: t.system,
    light: t.light,
    dark: t.dark,
  }

  return (
    <RadioGroup
      label={t.label}
      options={THEMES}
      value={pick}
      onPick={(next) => applyThemePick(next, setPick)}
      className="inline-grid grid-flow-col gap-0.5 rounded-[0.625rem] bg-surface p-[3px]"
    >
      {THEMES.map((each) => (
        <Radio
          key={each}
          value={each}
          className={cn(
            'grid h-7 cursor-pointer place-items-center rounded-[0.4375rem] px-2.5 text-small font-semibold transition-colors',
            'text-muted hover:text-text aria-checked:bg-accent-soft aria-checked:text-accent-text',
          )}
        >
          {labels[each]}
        </Radio>
      ))}
    </RadioGroup>
  )
}
