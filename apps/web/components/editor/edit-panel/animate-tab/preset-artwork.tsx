'use client'

// Distinct authored SVG preset artworks for every animation style tile in the Animate tab.

export function renderPresetArtwork(id: string) {
  switch (id) {
    case 'fadeIn':
      return (
        <>
          <rect x="6" y="7" width="5" height="12" rx="1.5" fill="currentColor" fillOpacity="0.18" />
          <rect x="13" y="7" width="5" height="12" rx="1.5" fill="currentColor" fillOpacity="0.48" />
          <rect x="20" y="7" width="6" height="12" rx="1.5" fill="currentColor" />
        </>
      )
    case 'fadeOut':
      return (
        <>
          <rect x="6" y="7" width="6" height="12" rx="1.5" fill="currentColor" />
          <rect x="14" y="7" width="5" height="12" rx="1.5" fill="currentColor" fillOpacity="0.48" />
          <rect x="21" y="7" width="5" height="12" rx="1.5" fill="currentColor" fillOpacity="0.18" />
        </>
      )
    case 'slideIn':
      return (
        <>
          <path
            d="M5 10h6M5 13h8M5 16h6"
            stroke="currentColor"
            strokeOpacity="0.42"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <rect x="15" y="6.5" width="11" height="13" rx="2.5" fill="currentColor" />
        </>
      )
    case 'slideOut':
      return (
        <>
          <rect x="6" y="6.5" width="11" height="13" rx="2.5" fill="currentColor" />
          <path
            d="M21 10h6M19 13h8M21 16h6"
            stroke="currentColor"
            strokeOpacity="0.42"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </>
      )
    case 'skewSlide':
      return (
        <>
          <path
            d="M5 16h5M6.5 11h6"
            stroke="currentColor"
            strokeOpacity="0.4"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path d="M16.5 6.5h9l-3 13h-9l3-13Z" fill="currentColor" />
        </>
      )
    case 'dropIn':
      return (
        <>
          <path
            d="M16 4v5.5M13.5 7.5 16 10l2.5-2.5"
            stroke="currentColor"
            strokeOpacity="0.55"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="10.5" y="12.5" width="11" height="8" rx="2" fill="currentColor" />
          <path d="M7 22h18" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )
    case 'popIn':
      return (
        <>
          <rect x="11" y="8" width="10" height="10" rx="2.5" fill="currentColor" />
          <path
            d="M8 5l1.8 1.8M24 5l-1.8 1.8M8 21l1.8-1.8M24 21l-1.8-1.8"
            stroke="currentColor"
            strokeOpacity="0.55"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )
    case 'popOut':
      return (
        <>
          <rect
            x="8.5"
            y="5.5"
            width="15"
            height="15"
            rx="3.5"
            stroke="currentColor"
            strokeOpacity="0.4"
            strokeWidth="1.3"
            strokeDasharray="2.2 2"
          />
          <rect x="12.5" y="9.5" width="7" height="7" rx="1.8" fill="currentColor" />
        </>
      )
    case 'zoomIn':
      return (
        <>
          <rect x="11" y="8" width="10" height="10" rx="2.2" fill="currentColor" fillOpacity="0.28" />
          <path
            d="M7 9.5V6h3.5M25 9.5V6h-3.5M7 16.5V20h3.5M25 16.5V20h-3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )
    case 'zoomOut':
      return (
        <>
          <rect x="12" y="9" width="8" height="8" rx="2" fill="currentColor" />
          <path
            d="M10.5 6.5H7V10M21.5 6.5H25V10M10.5 19.5H7V16M21.5 19.5H25V16"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )
    case 'springPop':
      return (
        <>
          <path
            d="M6.5 19.5c2-11 6-14 8.5-4.5s4.5 6 7-2.5 3-3 4 1"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="26" cy="13.5" r="2.2" fill="currentColor" />
        </>
      )
    case 'elasticPop':
      return (
        <>
          <ellipse
            cx="16"
            cy="13"
            rx="10"
            ry="4.5"
            stroke="currentColor"
            strokeOpacity="0.42"
            strokeWidth="1.3"
            strokeDasharray="2 2"
          />
          <ellipse
            cx="16"
            cy="13"
            rx="5.5"
            ry="7.5"
            fill="currentColor"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </>
      )
    case 'bounceIn':
      return (
        <>
          <path
            d="M5 19c2.5-11 6.5-11 9 0 1.8-6 4.7-6 6.5 0 1.2-3 2.8-3 4 0"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="24.5" cy="17.5" r="2.2" fill="currentColor" />
          <path d="M5 21.5h22" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )
    case 'blurIn':
    case 'blurOut':
      return (
        <>
          <circle cx="16" cy="13" r="9" fill="currentColor" fillOpacity="0.12" />
          <circle cx="16" cy="13" r="6" fill="currentColor" fillOpacity="0.32" />
          <circle cx="16" cy="13" r="3.2" fill="currentColor" fillOpacity={id === 'blurIn' ? 0.9 : 0.55} />
        </>
      )
    case 'wipeReveal':
    case 'wipeHide':
      return (
        <>
          <rect
            x="7.5"
            y="6"
            width="17"
            height="14"
            rx="2.5"
            stroke="currentColor"
            strokeOpacity="0.4"
            strokeWidth="1.25"
          />
          <path
            d={
              id === 'wipeReveal'
                ? 'M7.5 8.5A2.5 2.5 0 0 1 10 6h6v14h-6a2.5 2.5 0 0 1-2.5-2.5v-9Z'
                : 'M16 6h6a2.5 2.5 0 0 1 2.5 2.5v9A2.5 2.5 0 0 1 22 20h-6V6Z'
            }
            fill="currentColor"
          />
          <path d="M16 3.5v19" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )
    case 'irisReveal':
    case 'irisHide':
      return (
        <>
          <circle
            cx="16"
            cy="13"
            r="8"
            stroke="currentColor"
            strokeOpacity="0.42"
            strokeWidth="1.25"
            strokeDasharray="2 2"
          />
          <circle cx="16" cy="13" r={id === 'irisReveal' ? '4.8' : '3'} fill="currentColor" />
        </>
      )
    case 'blindsReveal':
      return (
        <>
          <rect x="7.5" y="5.5" width="17" height="3.2" rx="1.2" fill="currentColor" />
          <rect x="7.5" y="11.2" width="17" height="3.2" rx="1.2" fill="currentColor" fillOpacity="0.65" />
          <rect x="7.5" y="16.9" width="17" height="3.2" rx="1.2" fill="currentColor" fillOpacity="0.32" />
        </>
      )
    case 'strokeDraw':
    case 'strokeErase':
      return (
        <>
          <path
            d="M6 18.5C9.5 8 15 8 16.5 13.5S22.5 19 26 7.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray={id === 'strokeErase' ? '3 2.5' : undefined}
          />
          <circle
            cx={id === 'strokeDraw' ? '26' : '6'}
            cy={id === 'strokeDraw' ? '7.5' : '18.5'}
            r="2"
            fill="currentColor"
          />
        </>
      )
    case 'flipIn':
    case 'flipOut':
      return (
        <>
          <path
            d="M10 6.5 22 4.5v17l-12-2v-13Z"
            fill="currentColor"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path d="M16 3v20" stroke="currentColor" strokeOpacity="0.45" strokeDasharray="2 2" />
        </>
      )
    case 'swingIn':
    case 'pendulum':
      return (
        <>
          <circle cx="16" cy="5" r="1.75" fill="currentColor" />
          <path d="M16 6.5 21.5 16.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="22" cy="17.5" r="2.8" fill="currentColor" />
          <path
            d="M9.5 16.5a8 8 0 0 0 11 2.5"
            stroke="currentColor"
            strokeOpacity="0.4"
            strokeWidth="1.2"
            strokeDasharray="2 2"
            strokeLinecap="round"
          />
        </>
      )
    case 'wordRise':
      return (
        <>
          <rect x="6" y="12" width="8" height="4" rx="1.5" fill="currentColor" fillOpacity="0.5" />
          <rect x="16" y="8" width="10" height="4.5" rx="1.5" fill="currentColor" />
          <path d="M5 19.5h22" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.3" strokeLinecap="round" />
        </>
      )
    case 'letterDrop':
    case 'letterFall':
      return (
        <>
          <rect x="6.5" y="6.5" width="4.5" height="6" rx="1.2" fill="currentColor" fillOpacity="0.45" />
          <rect x="13.75" y="10" width="4.5" height="6" rx="1.2" fill="currentColor" fillOpacity="0.75" />
          <rect x="21" y="13.5" width="4.5" height="6" rx="1.2" fill="currentColor" />
        </>
      )
    case 'typewriter':
      return (
        <>
          <path d="M7.5 8.5h9M12 8.5v9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M21 6.5v13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'waveIn':
      return (
        <>
          <circle cx="7" cy="16" r="2.1" fill="currentColor" fillOpacity="0.45" />
          <circle cx="13" cy="11" r="2.1" fill="currentColor" fillOpacity="0.7" />
          <circle cx="19" cy="15" r="2.1" fill="currentColor" fillOpacity="0.85" />
          <circle cx="25" cy="10" r="2.1" fill="currentColor" />
        </>
      )
    case 'glitchIn':
      return (
        <>
          <rect x="7" y="6.5" width="14" height="3" rx="1" fill="currentColor" />
          <rect x="12" y="11.5" width="13" height="3" rx="1" fill="currentColor" fillOpacity="0.6" />
          <rect x="8.5" y="16.5" width="12" height="3" rx="1" fill="currentColor" fillOpacity="0.85" />
        </>
      )
    case 'float':
      return (
        <>
          <path
            d="M6 16.5c3.5-4 6.5-4 10 0s6.5 4 10 0"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <circle cx="16" cy="10.5" r="4" fill="currentColor" />
        </>
      )
    case 'pulse':
      return (
        <>
          <circle cx="16" cy="13" r="8" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1.3" />
          <circle cx="16" cy="13" r="4.5" fill="currentColor" />
        </>
      )
    case 'breathe':
      return (
        <>
          <rect
            x="7"
            y="5.5"
            width="18"
            height="15"
            rx="4.5"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="1.3"
          />
          <rect x="10.5" y="8.5" width="11" height="9" rx="3" fill="currentColor" fillOpacity="0.75" />
        </>
      )
    case 'heartbeat':
      return (
        <path
          d="M5 13.5h5l2-5.5 3 10.5 2.5-7 2 2h7.5"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'spin':
      return (
        <>
          <path d="M22 13a6 6 0 1 1-1.8-4.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M20.5 5.8v3.4h-3.4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )
    case 'wiggle':
      return (
        <path
          d="M7 13l3-4 3 8 3-8 3 8 3-4"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'shake':
      return (
        <>
          <path
            d="M6 10l-2 3 2 3M26 10l2 3-2 3"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="10.5" y="7.5" width="11" height="11" rx="2.5" fill="currentColor" />
        </>
      )
    case 'jello':
      return (
        <path
          d="M10.5 7h11c1.2 4-.8 8 1 12h-13c1.8-4-.2-8 1-12Z"
          fill="currentColor"
          fillOpacity="0.25"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinejoin="round"
        />
      )
    case 'shimmer':
      return (
        <>
          <rect
            x="8"
            y="6"
            width="16"
            height="14"
            rx="3"
            fill="currentColor"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <path d="M13 6 19 20" stroke="currentColor" strokeWidth="2.4" strokeOpacity="0.75" />
        </>
      )
    case 'arc':
      return <path d="M6 19Q16 3 26 19" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    case 'scurve':
      return <path d="M6 19C12 5 20 21 26 7" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    case 'loop':
      return <ellipse cx="16" cy="13" rx="9" ry="5.5" stroke="currentColor" strokeWidth="1.65" />
    case 'line':
      return <path d="M6 17 26 9" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    default:
      return <rect x="10" y="7" width="12" height="12" rx="3" fill="currentColor" />
  }
}
