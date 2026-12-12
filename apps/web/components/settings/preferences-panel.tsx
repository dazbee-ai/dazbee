// Settings → Preferences: Theme (System / Light / Dark) and Language switches.
import { LocaleSwitch } from '@/components/library/locale-switch.tsx'
import { ThemeSwitch } from '@/components/library/theme-switch.tsx'
import type { Messages } from '@/lib/i18n/index.ts'

export function PreferencesPanel({ t }: { t: Messages }) {
  return (
    <div data-testid="preferences-panel" className="flex flex-col gap-4">
      <section aria-labelledby="look-language-title" className="rounded-[1.25rem] border border-line bg-card p-5">
        <h3 id="look-language-title" className="text-lead font-semibold tracking-[-0.015em] text-text">
          {t.settings.lookAndLanguage}
        </h3>
        <div className="mt-1 flex flex-col divide-y divide-line">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <span className="text-body text-text">{t.theme.label}</span>
            <ThemeSwitch />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5">
            <span className="text-body text-text">{t.language.label}</span>
            <LocaleSwitch />
          </div>
        </div>
      </section>
    </div>
  )
}
