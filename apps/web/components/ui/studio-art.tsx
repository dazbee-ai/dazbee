import type { ReactNode } from 'react'

import type { StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { stamps } from '@/lib/studio-stamps.ts'

export function FormatArt({ id }: { id: StudioFormatId }) {
  return <StudioArt kind={id} className="-mt-2 -mb-1 size-18 [fill-opacity:0.75]" />
}

export function StudioArt({
  kind,
  className,
  scene = false,
  children,
}: {
  kind: keyof typeof stamps | 'cards'
  className?: string | undefined
  scene?: boolean | 'plain'
  children?: ReactNode
}) {
  const { color, spot, contour } = stamps[kind === 'cards' ? 'media' : kind]
  return (
    <svg
      aria-hidden
      data-art={kind}
      className={cn('block shrink-0 overflow-visible', className)}
      viewBox={scene ? '-34 -7 148 94' : '0 0 80 80'}
      fill="none"
      stroke="var(--text)"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {scene === true && (
        <g strokeWidth="1.1">
          <path d="M-30 59C-22 40 -5 60 -15 64C-24 66 -21 45 3 49M76 35C101 40 114 8 97 12C86 16 100 37 111 19" />
          <path d="M-14 22q9 0 10-11 0 10 10 11-10 0-10 10-1-10-10-10M86 64l6-11 7 10Z" fill={color} stroke="none" />
        </g>
      )}
      {children ?? (
        <g transform="translate(0 14.4) scale(.8)" strokeWidth={scene ? 1.9 : 2.65}>
          <path fill={color} stroke="none" d={spot} />
          <path d={contour} />
        </g>
      )}
    </svg>
  )
}
