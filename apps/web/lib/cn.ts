import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/** The named text sizes from tokens.css (`text-label`, `text-title`), so merging knows them for sizes, not colours. */
export const TEXT_SIZES = [
  'micro',
  'tiny',
  'caption',
  'label',
  'small',
  'body',
  'lead',
  'heading',
  'heading-lg',
  'title',
  'display',
  'ctl-lg',
  'ctl',
  'ctl-sm',
  'ctl-xs',
] as const

/** The named radii from tokens.css (`rounded-row`, `rounded-card`), so merging lets later radii override them. */
const RADII = ['row', 'card'] as const

const merge = extendTailwindMerge({ extend: { theme: { text: [...TEXT_SIZES], radius: [...RADII] } } })

/** Joins class names, letting later Tailwind classes win over earlier ones. */
export const cn = (...classes: ClassValue[]) => merge(clsx(classes))
