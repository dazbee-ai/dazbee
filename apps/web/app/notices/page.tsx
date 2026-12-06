// The third-party notices: each icon, sticker, illustration and artwork set Dazbee bundles for agents to place, its
// name linking to its site in a new tab, its maker credited where its notice names one, with its version, its licence's
// name and the full licence text revealed on demand. Open to anyone, signed in or not.
import Link from 'next/link'

import { SET_NOTICES } from '@dazbee/graphics/notices'

import { buttonStyles } from '@/components/ui/button.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { CaretDownIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { format } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'

const WORDMARK = 'dazbee'

export async function generateMetadata() {
  return { title: (await getMessages()).pages.notices.title }
}

/** A version or a licence's name kept left to right in any language's line, so 2026-11-22 never reads 22-11-2026. */
function leftToRight(text: string): string {
  return `\u2066${text}\u2069`
}

export default async function NoticesPage() {
  const words = (await getMessages()).pages.notices
  return (
    <main className="studio-hero-bg min-h-dvh text-text">
      <div className="mx-auto flex w-full max-w-[52.5rem] flex-col px-6 pt-9 pb-16 sm:px-10">
        <Link
          href="/"
          aria-label={words.action}
          className={cn(
            'mb-7 inline-flex items-center gap-2.5 self-start rounded-lg text-[1.0625rem] font-semibold tracking-[-0.02em] text-text',
            FOCUS_RING,
          )}
        >
          <DazbeeMark size={18} />
          <span>{WORDMARK}</span>
        </Link>
        <header className="flex flex-col gap-2">
          <h1 className="text-[2.5rem] leading-[2.875rem] font-medium tracking-[-0.035em]">{words.title}</h1>
          <p className="max-w-[42rem] text-body text-muted">{words.line}</p>
        </header>
        <div className="mt-7 flex max-w-[47.5rem] flex-col gap-2.5">
          {SET_NOTICES.map((notice, i) => (
            <section
              key={notice.title}
              aria-labelledby={`notice-${i}`}
              data-testid="notice"
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 rounded-[1.25rem] border border-line bg-card px-4.5 py-4"
            >
              <h2 id={`notice-${i}`} className="text-body font-semibold text-text">
                <a href={notice.homepage} target="_blank" rel="noreferrer" className="hover:underline">
                  {notice.title}
                </a>
              </h2>
              {notice.creator && (
                <p className="col-start-2 row-span-2 row-start-1 self-center text-end text-caption text-muted">
                  {words.by}{' '}
                  <a
                    href={notice.creator.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-text hover:underline"
                  >
                    {notice.creator.name}
                  </a>
                </p>
              )}
              <p className="col-start-1 font-mono text-caption text-muted">
                {format(words.about, { version: leftToRight(notice.version), licence: leftToRight(notice.licence) })}
              </p>
              <details className="group col-span-full mt-2">
                <summary
                  aria-label={words.toggleLicence}
                  className={cn(
                    'inline-flex cursor-pointer list-none items-center rounded-md p-1 text-muted transition-colors hovered:bg-hover hovered:text-text [&::-webkit-details-marker]:hidden',
                    FOCUS_RING,
                  )}
                >
                  <CaretDownIcon
                    size={14}
                    aria-hidden
                    className="transition-transform duration-[var(--chrome-fast)] group-open:rotate-180"
                  />
                </summary>
                <div
                  dir="ltr"
                  lang="en"
                  className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-3 text-small text-muted"
                >
                  {notice.paragraphs.map((paragraph, pIndex) => (
                    <p key={pIndex}>{paragraph}</p>
                  ))}
                </div>
              </details>
            </section>
          ))}
        </div>
        <Link href="/" className={cn(buttonStyles({ variant: 'outline', size: 'lg' }), 'mt-8 self-start')}>
          {words.action}
        </Link>
      </div>
    </main>
  )
}
