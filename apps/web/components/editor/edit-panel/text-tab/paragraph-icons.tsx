// Vertical alignment icon for the Text tab's Paragraph section.
import type { ReactNode } from 'react'

/** A text box with two lines of text at its top, middle or bottom. */
export function VerticalPlaceIcon({ place }: { place: 'top' | 'middle' | 'bottom' }) {
  const y = { top: 7.5, middle: 10.5, bottom: 13.5 }[place]
  return (
    <Drawn>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d={`M7.5 ${y}h9M7.5 ${y + 3}h6`} />
    </Drawn>
  )
}

function Drawn({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}
