'use client'

// Concave outer shoulder fillets + bottom seam bridge that physically fuse the expanded ToolDock
// pill onto the TimelineDrawer's top border into one molded surface.
// On open, delay fillets briefly until bottom corners flatten; on close, hide fillets first so they never poke past rounded corners.
const FILLET_IN = 'transform 200ms cubic-bezier(0.32, 0.72, 0, 1) 70ms, opacity 160ms ease-out 70ms'
const FILLET_OUT = 'transform 110ms ease-out, opacity 90ms ease-out'

/**
 * Concave outer shoulder fillets + bottom seam bridge that smoothly fuse the ToolDock pill
 * onto the TimelineDrawer's top border when expanded.
 */
export function DockShoulderFillets({ expanded }: { expanded: boolean }) {
  const filletStyle = {
    width: 20,
    height: 19,
    bottom: -1,
    opacity: expanded ? 1 : 0,
    transform: expanded ? 'scaleY(1)' : 'scaleY(0.55)',
    transformOrigin: 'bottom',
    transition: expanded ? FILLET_IN : FILLET_OUT,
    willChange: 'transform, opacity',
  } as const

  return (
    <>
      {/* Bottom seam cover: erases the 1px drawer top border directly underneath the tool island */}
      <span
        aria-hidden
        style={{
          bottom: -1,
          height: 2,
          opacity: expanded ? 1 : 0,
          transition: expanded ? 'opacity 140ms ease-out 50ms' : 'opacity 90ms ease-out',
        }}
        className="pointer-events-none absolute inset-x-0 z-10 bg-side"
      />

      {/* Start-side concave quarter-circle shoulder */}
      <div aria-hidden style={{ ...filletStyle, insetInlineStart: -19 }} className="pointer-events-none absolute z-10">
        <svg width="20" height="19" viewBox="0 0 20 19" fill="none" className="block rtl:-scale-x-100">
          <path d="M 20,0 L 20,19 L 0,19 C 10.5,19 18.5,10.5 18.5,0 Z" fill="var(--side)" />
          <path d="M 0,18.5 C 10.5,18.5 18.5,10.5 18.5,0" stroke="var(--side-edge)" strokeWidth={1} />
        </svg>
      </div>

      {/* End-side concave quarter-circle shoulder */}
      <div aria-hidden style={{ ...filletStyle, insetInlineEnd: -19 }} className="pointer-events-none absolute z-10">
        <svg width="20" height="19" viewBox="0 0 20 19" fill="none" className="block rtl:-scale-x-100">
          <path d="M 0,0 L 0,19 L 20,19 C 9.5,19 1.5,10.5 1.5,0 Z" fill="var(--side)" />
          <path d="M 20,18.5 C 9.5,18.5 1.5,10.5 1.5,0" stroke="var(--side-edge)" strokeWidth={1} />
        </svg>
      </div>
    </>
  )
}
