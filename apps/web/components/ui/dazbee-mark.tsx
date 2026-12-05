/**
 * Dazbee's Studio mark: three stacked rounded bars stepping down from ink to cobalt accent.
 * Decorative; the wordmark or accessible label sits beside it.
 */
export function DazbeeMark({ size = 20 }: { size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" width={size} height={size} className="shrink-0">
      <rect x="1" y="1" width="18" height="5" rx="2.5" fill="var(--text)" />
      <rect x="1" y="7.5" width="13" height="5" rx="2.5" fill="var(--text)" />
      <rect x="1" y="14" width="8" height="5" rx="2.5" fill="var(--accent)" />
    </svg>
  )
}
