// Two-tone navigation marks. Each has one coloured plane and a current-colour outline.
const marks = {
  home: (
    <>
      <path d="M3 10 12 3l9 7v10H3Z" fill="var(--plane)" />
      <path d="M9 20v-7h6v7" />
    </>
  ),
  projects: (
    <>
      <path d="M2 18V5h7l3 3h8v11H3Z" />
      <path d="M2 19l3-9h17l-3 9Z" fill="var(--plane)" />
    </>
  ),
  templates: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <path d="m17.5 2 4.5 4.5-4.5 4.5L13 6.5Z" fill="var(--plane)" />
    </>
  ),
  assets: (
    <>
      <rect x="6" y="3" width="15" height="15" rx="2" />
      <rect x="3" y="6" width="15" height="15" rx="2" fill="var(--side)" />
      <path d="m3 17 5-5 4 4 2-2 4 4v2H3Z" fill="var(--plane)" />
      <circle cx="13" cy="10" r="1" fill="currentColor" />
    </>
  ),
  brand: (
    <>
      <path d="M7 15h14v6H7m1-7 9-9 4 4-9 9" />
      <rect x="3" y="3" width="7" height="18" rx="1.5" fill="var(--plane)" />
      <path d="M3 9h7m-3.5 7v.2" />
    </>
  ),
  layers: (
    <>
      <path d="m2 7 10-5 10 5-10 5Z" fill="var(--plane)" />
      <path d="m2 12 10 5 10-5M2 17l10 5 10-5" />
    </>
  ),
  pages: (
    <>
      <path d="M5 6H3v15h13v-2" />
      <path d="M7 3h9l5 5v9H7Z" fill="var(--plane)" />
      <path d="M16 3v5h5m-10 5h6" />
    </>
  ),
  versions: (
    <>
      <circle cx="12" cy="12" r="9" fill="var(--plane)" />
      <path d="M12 6v6l4 2" />
    </>
  ),
}
export type NavigationMark = keyof typeof marks

export function NavigationIcon({ name }: { name: NavigationMark }) {
  return (
    <svg
      aria-hidden
      className="nav-mark size-6 shrink-0"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      {marks[name]}
    </svg>
  )
}
