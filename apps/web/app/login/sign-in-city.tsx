// The sign-in page's picture: a small city in the app's tones, with the sample ad on three of its
// screens (a Story on a tower, a Square on a rooftop billboard, a Banner on a shopfront), each with its
// name and size above it and the Story outlined as selected. Decorative only.
//
// The city is drawn on a 720 × 900 stage that covers the half it sits in, cropped at the edges. Every
// place and size on it is a mock pixel over 7.2 in `cqw`, the stage's own width, so the screens and
// their words keep their place on the buildings at any size.
import type { CSSProperties, ReactNode } from 'react'

import type { Messages } from '@/lib/i18n/en.ts'

type Sample = Messages['signIn']['sample']

/** The sample brand's own colours, which its ad keeps in either theme. */
const BRAND = {
  navy: 'var(--sample-navy)',
  cream: 'var(--sample-cream)',
  fade: 'transparent',
  shade: 'color-mix(in srgb, var(--sample-navy) 90%, transparent)',
}
const PICTURE = '/sign-in/cold-brew.webp'

/** A length of `n` mock pixels on the 720-wide stage. */
const u = (n: number) => `${n / 7.2}cqw`
const box = (left: number, top: number, width: number, height: number): CSSProperties => ({
  left: u(left),
  top: u(top),
  width: u(width),
  height: u(height),
})

export function SignInCity({ sample }: { sample: Sample }) {
  return (
    <div
      data-testid="sign-in-city"
      dir="ltr"
      className="relative size-full overflow-hidden select-none [container-type:size]"
    >
      <div className="absolute top-1/2 start-1/2 aspect-[4/5] w-[max(100cqw,80cqh)] -translate-x-1/2 -translate-y-1/2 [container-type:inline-size]">
        <City />
        <Screen
          name={sample.screens.story}
          size="1080×1920"
          selected
          label={[90, 240]}
          frame={[85, 257, 172, 298]}
          design={[216, 384, 0.75]}
        >
          <StoryAd sample={sample} />
        </Screen>
        <Screen
          name={sample.screens.square}
          size="1080×1080"
          label={[398, 346]}
          frame={[393, 363, 190, 190]}
          design={[300, 300, 0.6]}
        >
          <SquareAd sample={sample} />
        </Screen>
        <Screen
          name={sample.screens.banner}
          size="970×250"
          label={[380, 614]}
          frame={[375, 631, 297, 84]}
          design={[388, 100, 0.74]}
        >
          <BannerAd sample={sample} />
        </Screen>
      </div>
    </div>
  )
}

/** The sky, the blocks, the tower, the shop, the billboard's poles and the road. */
function City() {
  return (
    <svg aria-hidden viewBox="0 0 720 900" className="absolute inset-0 size-full">
      <defs>
        <linearGradient id="city-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--hero-top)" />
          <stop offset=".8" stopColor="var(--bg)" />
        </linearGradient>
        <pattern id="city-windows" width="22" height="26" patternUnits="userSpaceOnUse">
          <rect x="6" y="8" width="10" height="12" fill="var(--city-window)" />
          <rect x="6" y="8" width="10" height="12" fill="var(--city-lit)" />
        </pattern>
        <pattern id="city-floors" width="10" height="18" patternUnits="userSpaceOnUse">
          <rect width="10" height="1" fill="var(--city-floor)" />
        </pattern>
      </defs>
      <rect width="720" height="900" fill="url(#city-sky)" />
      <circle cx="566" cy="196" r="46" fill="var(--city-orb)" />
      <g fill="var(--city-far)">
        <rect x="0" y="470" width="64" height="300" />
        <rect x="250" y="400" width="58" height="370" />
        <rect x="300" y="452" width="44" height="318" />
        <rect x="470" y="430" width="64" height="340" />
        <rect x="640" y="410" width="80" height="360" />
      </g>
      <g fill="var(--city-mid)">
        <rect x="40" y="540" width="40" height="230" />
        <rect x="520" y="300" width="70" height="470" />
        <rect x="584" y="372" width="46" height="398" />
      </g>
      <line x1="555" y1="300" x2="555" y2="262" stroke="var(--city-mid)" strokeWidth="2" />
      <rect x="520" y="300" width="70" height="470" fill="url(#city-floors)" />
      <g fill="var(--city-near)">
        <rect x="290" y="500" width="56" height="270" />
        <rect x="612" y="470" width="108" height="300" />
      </g>
      <rect x="64" y="218" width="214" height="552" fill="var(--city-block)" />
      <rect x="118" y="186" width="106" height="32" fill="var(--city-base)" />
      <line x1="171" y1="186" x2="171" y2="140" stroke="var(--city-pole)" strokeWidth="2" />
      <circle cx="171" cy="138" r="3" fill="var(--accent)" />
      <rect x="76" y="586" width="190" height="134" fill="url(#city-windows)" />
      <rect x="64" y="726" width="214" height="44" fill="var(--city-base)" />
      <rect x="146" y="736" width="50" height="34" fill="var(--city-window)" />
      <rect x="330" y="606" width="390" height="164" fill="var(--city-block)" />
      <rect x="330" y="726" width="390" height="44" fill="var(--city-base)" />
      <g fill="var(--city-window)">
        <rect x="356" y="736" width="60" height="34" />
        <rect x="436" y="736" width="60" height="34" />
        <rect x="620" y="736" width="72" height="34" />
      </g>
      <g stroke="var(--city-pole)">
        <line x1="420" y1="552" x2="420" y2="606" strokeWidth="3" />
        <line x1="556" y1="552" x2="556" y2="606" strokeWidth="3" />
        <line x1="396" y1="572" x2="580" y2="572" strokeWidth="2" />
      </g>
      <rect x="0" y="770" width="720" height="130" fill="var(--city-road)" />
      <line x1="0" y1="770" x2="720" y2="770" stroke="var(--city-pole)" strokeWidth="1" />
      <line x1="0" y1="836" x2="720" y2="836" stroke="var(--city-lane)" strokeWidth="3" strokeDasharray="28 22" />
      <g stroke="var(--city-pole)" strokeWidth="2" fill="none">
        <path d="M300 770 V678 h14" />
        <path d="M706 770 V678 h-14" />
      </g>
      <g fill="var(--accent)" opacity=".9">
        <rect x="312" y="676" width="10" height="4" rx="2" />
        <rect x="684" y="676" width="10" height="4" rx="2" />
      </g>
    </svg>
  )
}

/**
 * One screen in the city: its name and size above it, its dark edge, and the ad drawn at `design`'s
 * size and scaled down into it.
 */
function Screen({
  name,
  size,
  selected = false,
  label: [labelX, labelY],
  frame: [x, y, width, height],
  design: [designWidth, designHeight, scale],
  children,
}: {
  name: string
  size: string
  selected?: boolean
  label: [number, number]
  frame: [number, number, number, number]
  design: [number, number, number]
  children: ReactNode
}) {
  return (
    <>
      <div
        className="absolute z-3 flex items-baseline whitespace-nowrap"
        style={{ left: u(labelX), top: u(labelY), gap: u(6), fontSize: u(12), lineHeight: u(14) }}
      >
        <span className={selected ? 'font-semibold text-accent-text' : 'font-semibold text-text'}>{name}</span>
        <span className="font-mono text-muted" style={{ fontSize: u(10) }}>
          {size}
        </span>
      </div>
      <div
        className={
          selected ? 'absolute z-2 bg-city-screen outline-[1.5px] outline-accent' : 'absolute z-2 bg-city-screen'
        }
        style={{ ...box(x, y, width, height), borderRadius: u(4), outlineOffset: selected ? u(4) : undefined }}
      />
      <div className="absolute z-2 overflow-hidden" style={box(x + 5, y + 5, width - 10, height - 10)}>
        <div
          className="absolute start-0 top-0 origin-top-left"
          style={{ width: u(designWidth), height: u(designHeight), transform: `scale(${scale})` }}
        >
          {children}
        </div>
      </div>
    </>
  )
}

/** The sample ad's picture, covering the box it is given. */
function Picture({ style }: { style: CSSProperties }) {
  return <img src={PICTURE} alt="" className="absolute object-cover" style={style} />
}

/** An ad's Order now pill. */
function Cta({ text, height, dark = false }: { text: string; height: number; dark?: boolean }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-bold"
      style={{
        height: u(height),
        padding: `0 ${u(12)}`,
        fontSize: u(11),
        background: dark ? BRAND.navy : BRAND.cream,
        color: dark ? BRAND.cream : BRAND.navy,
      }}
    >
      {text}
    </span>
  )
}

function StoryAd({ sample }: { sample: Sample }) {
  return (
    <div className="absolute inset-0" style={{ background: BRAND.navy }}>
      <Picture style={{ inset: 0, height: '62%', width: '100%' }} />
      <div
        className="absolute flex flex-col"
        style={{ left: u(14), right: u(14), bottom: u(16), gap: u(6), color: BRAND.cream }}
      >
        <span className="uppercase opacity-80" style={{ fontSize: u(10), letterSpacing: '0.08em' }}>
          {sample.brand}
        </span>
        <span className="font-bold" style={{ fontSize: u(24), lineHeight: 1.02 }}>
          {sample.headline}
        </span>
        <span className="flex items-center justify-between">
          <span className="font-mono" style={{ fontSize: u(15) }}>
            {sample.price}
          </span>
          <Cta text={sample.cta} height={26} />
        </span>
      </div>
    </div>
  )
}

function SquareAd({ sample }: { sample: Sample }) {
  return (
    <div className="absolute inset-0">
      <Picture style={{ inset: 0, width: '100%', height: '100%' }} />
      <span className="absolute inset-0" style={{ background: `linear-gradient(${BRAND.fade} 30%, ${BRAND.shade})` }} />
      <div
        className="absolute flex items-end justify-between"
        style={{ left: u(16), right: u(16), bottom: u(16), color: BRAND.cream }}
      >
        <span className="flex flex-col" style={{ gap: u(4) }}>
          <span className="font-bold whitespace-pre-line" style={{ fontSize: u(26), lineHeight: 1 }}>
            {sample.headlineLines}
          </span>
          <span className="font-mono" style={{ fontSize: u(14) }}>
            {sample.price}
          </span>
        </span>
        <Cta text={sample.cta} height={28} />
      </div>
    </div>
  )
}

function BannerAd({ sample }: { sample: Sample }) {
  return (
    <div className="absolute inset-0" style={{ background: BRAND.cream }}>
      <Picture style={{ top: 0, bottom: 0, insetInlineEnd: 0, width: '30%', height: '100%' }} />
      <div
        className="absolute flex items-center justify-between"
        style={{
          top: 0,
          bottom: 0,
          insetInlineStart: u(18),
          insetInlineEnd: '30%',
          paddingInlineEnd: u(14),
          color: BRAND.navy,
        }}
      >
        <span
          className="font-bold whitespace-pre-line"
          style={{ fontSize: u(22), lineHeight: 1, letterSpacing: '-0.01em' }}
        >
          {sample.headlineLines}
        </span>
        <Cta text={sample.cta} height={28} dark />
      </div>
    </div>
  )
}
