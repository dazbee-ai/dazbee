// What a phone shows in place of the app: the Studio wordmark, the laptop tile and a line saying Dazbee for
// small screens is coming, to open it on a computer or a tablet for now. The root layout puts it first in the
// body, hidden; globals.css shows it, and hides everything else, on a screen a phone's size (`.phone-soon`).
// It is hidden by its own style too, so it stays hidden while the page's styles are not loaded or are swapped.
import { DazbeeMark } from './dazbee-mark.tsx'
import { EmptyArt } from './empty-art.tsx'

const WORDMARK = 'dazbee'

export function PhoneSoon({ title, line }: { title: string; line: string }) {
  return (
    <main
      className="phone-soon studio-hero-bg min-h-dvh flex-col items-center justify-center gap-3.5 px-8 text-center text-text"
      style={{ display: 'none' }}
    >
      <div className="mb-6 flex items-center gap-2.5 text-[1.125rem] font-semibold tracking-[-0.02em]">
        <DazbeeMark size={18} />
        <span>{WORDMARK}</span>
      </div>
      <EmptyArt kind="computer" className="size-16 rounded-[1.125rem] text-text" />
      <h1 className="text-[1.5rem] leading-[1.2] font-semibold tracking-[-0.02em] text-balance">{title}</h1>
      <p className="max-w-xs text-body text-muted text-balance">{line}</p>
    </main>
  )
}
