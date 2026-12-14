// The sign-in page's picture: a small city in cobalt and ink, with the sample ad on three of its
// screens (a Story on a tower, a Square on a rooftop billboard, a Banner on a shopfront), each with its
// name and size above it and the Story outlined as selected. Decorative only.
//
// The city is drawn on a 720 × 900 stage with the sky and street extending past its edges. Every
// place and size on it is a mock pixel over 7.2 in `cqw`, the stage's own width, so the screens and
// their words keep their place on the buildings at any size.
import type { CSSProperties, ReactNode } from 'react'

import type { Messages } from '@/lib/i18n/en.ts'

type Sample = Messages['signIn']['sample']

/** The sample brand's own colours, which its ad keeps in either theme. */
const BRAND = {
  navy: 'var(--sample-navy)',
  paper: 'var(--sample-paper)',
  white: 'var(--on-accent)',
  blue: 'var(--accent-solid)',
}
const PICTURE = '/sign-in/cold-brew.svg'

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
      <div className="absolute top-1/2 start-1/2 aspect-[4/5] w-[min(100cqw,112cqh)] -translate-x-1/2 -translate-y-1/2 [container-type:inline-size]">
        <City />
        <Screen
          name={sample.screens.story}
          size="1080×1920"
          selected
          label={[90, 234]}
          frame={[85, 257, 172, 298]}
          design={[216, 384, 0.75]}
        >
          <StoryAd sample={sample} />
        </Screen>
        <Screen
          name={sample.screens.square}
          size="1080×1080"
          label={[398, 338]}
          frame={[393, 363, 190, 190]}
          design={[300, 300, 0.6]}
        >
          <SquareAd sample={sample} />
        </Screen>
        <Screen
          name={sample.screens.banner}
          size="970×250"
          label={[380, 611]}
          frame={[375, 631, 297, 84]}
          design={[388, 100, 0.74]}
        >
          <BannerAd sample={sample} />
        </Screen>
      </div>
    </div>
  )
}

/** The skyline extends beyond the stage to fill both wide and tall screens. */
function City() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 720 900"
      className="absolute inset-0 size-full overflow-visible"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id="city-sky" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--hero-top)" />
          <stop offset="1" stopColor="var(--city-orb)" />
        </linearGradient>
        <pattern id="tower-glass" width="28" height="34" patternUnits="userSpaceOnUse" x="82" y="588">
          <rect width="15" height="22" rx="1" fill="var(--city-window)" />
          <path d="M0 22V0H15M0 8H15" stroke="var(--city-ink)" opacity=".5" />
        </pattern>
        <pattern id="city-floors" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M0 4H24M0 8H24" stroke="var(--city-floor)" strokeWidth="1.5" />
        </pattern>
        <pattern id="distant-lights" width="42" height="54" patternUnits="userSpaceOnUse">
          <path d="M5 6v7m12 -7v7m12 18v7" stroke="var(--city-lit)" strokeWidth="4" strokeLinecap="butt" />
        </pattern>
      </defs>
      <rect x="-720" y="-900" width="2160" height="1000" fill="var(--hero-top)" />
      <rect x="-720" y="99" width="2160" height="676" fill="url(#city-sky)" />

      {/* A cobalt disc, wisps of cloud and a few points of light above the rooftops. */}
      <circle cx="482" cy="225" r="67" fill="var(--accent-solid)" />
      <g stroke="var(--accent-text)" strokeWidth="1.6">
        <path
          d="M302 252h119c-6-10-19-11-29-9-8-27-47-21-50 0-8-6-22-2-25 9M280 252h9M349 262h96M532 195h66c-4-8-13-10-22-8-9-17-28-12-32 7M607 195h25"
          fill="var(--hero-top)"
        />
        <path d="M82 167q0 10 10 10-10 0-10 10 0-10-10-10 10 0 10-10ZM340 153q0 15 14 15-14 0-14 15 0-15-14-15 14 0 14-15ZM628 251q0 11 10 11-10 0-10 11 0-11-10-11 10 0 10-11Z" />
        <path d="M498 -66v15m-7 -8h14M143 -95v12m-6 -6h12M647 46v10m-5 -5h10M262 180v8m-4-4h8M591 123v9m-4-5h8M370 304v7m-4-4h8M42 283v8m-4-4h8" />
      </g>
      <path
        d="M72 -60h.1M138 36h.1M348 -90h.1M310 62h.1M543 13h.1M609 -71h.1M201 -174h.1M500 -196h.1M204 92h.1M235 159h.1M407 191h.1M379 276h.1M586 230h.1M647 163h.1M307 210h.1M126 122h.1M60 228h.1M697 302h.1M468 112h.1"
        stroke="var(--accent-text)"
        strokeWidth="3"
      />

      {/* Silhouettes, set back behind the signs. */}
      <path
        fill="var(--city-far)"
        d="M-720 770V460H25V396H101V770ZM241 770V373H316V416H384V479H478V770ZM504 770V307H571V331H632V401H720V367H1440V770Z"
      />
      <path
        fill="var(--city-mid)"
        d="M-720 770V549H-26V331H28V463H92V770ZM264 770V446H347V479H397V770ZM573 770V324H600V282H651V402H684V350H752V498H1440V770Z"
      />
      <path fill="url(#city-floors)" d="M600 283H651V539H600ZM266 447H347V669H266ZM-26 332H28V513H-26Z" />
      <path d="M603 282v-9h22v-25m-15 34v-28m40 27v138M306 372v-29" stroke="var(--city-mid)" strokeWidth="3" />
      <path
        fill="var(--city-near)"
        d="M-720 770V513H91V770ZM275 770V552H365V504H394V770ZM586 770V457H669V417H751V506H1440V770Z"
      />
      <path fill="url(#distant-lights)" d="M-78 515H90V770H-78ZM276 556H365V770H276ZM593 459H776V736H593Z" />

      {/* Tower, rooftop billboard and shopfront. */}
      <g stroke="var(--city-ink)" strokeWidth="1.7">
        <path d="M133 222v-30h83v30M171 192v-44M191 192v-21" fill="var(--city-base)" />
        <circle cx="171" cy="146" r="4" fill="var(--accent)" stroke="none" />
        <path d="M64 221l26-14h213v563H64Z" fill="var(--city-base)" />
        <path d="M278 221l25-14M287 233v507M295 229v511" opacity=".55" />
        <path d="M64 221H278V770H64Z" fill="var(--city-block)" />
        <path d="M59 216H282V224H59ZM59 573H282V580H59Z" fill="var(--city-base)" />
        <path d="M82 588h180v125H82Z" fill="url(#tower-glass)" stroke="none" />
        <path
          d="M82 588h15v22H82ZM166 622h15v22h-15ZM222 656h15v22h-15ZM110 690h15v22h-15Z"
          fill="var(--city-lit)"
          stroke="none"
        />
        <path d="M64 724H278M141 770v-38h60v38m-30-37v37" />
        <path d="M416 548v48h9v-48M552 548v48h9v-48" fill="var(--city-base)" />
        <path d="M401 572h175M425 553l127 43M425 596l127-43" />
        <path d="M342 600H890V770H342Z" fill="var(--city-block)" />
        <path d="M336 596H895V604H336ZM338 725H895V733H338Z" fill="var(--city-base)" />
        <path d="M361 770v-28h101v28m-52-28v28m114 0v-28h125v28m-64-28v28" fill="var(--city-window)" />
      </g>
      <path d="M-720 770H1440V1800H-720Z" fill="var(--city-road)" />
      <path d="M-720 770H1440M-720 783H1440" stroke="var(--city-pole)" strokeWidth="2" />
      <path d="M-720 838H1440" stroke="var(--city-lane)" strokeDasharray="36 38" strokeWidth="4" />
      <path
        d="M31 770V656q0 -17 18 -17M319 770v-95q0 -9 10 -9M706 770V644q0 -10 -12 -10"
        stroke="var(--city-ink)"
        strokeWidth="2.5"
      />
      <path d="M44 639h10m271 27h9M687 634h11" stroke="var(--accent)" strokeWidth="5" />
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
        <span className="font-mono text-text" style={{ fontSize: u(10) }}>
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
        background: dark ? BRAND.blue : BRAND.white,
        color: dark ? BRAND.white : BRAND.blue,
      }}
    >
      {text}
    </span>
  )
}

function StoryAd({ sample }: { sample: Sample }) {
  return (
    <div className="absolute inset-0" style={{ background: BRAND.blue }}>
      <Picture style={{ inset: 0, height: '60%', width: '100%' }} />
      <div
        className="absolute flex flex-col"
        style={{ left: u(14), right: u(14), bottom: u(16), gap: u(6), color: BRAND.white }}
      >
        <span className="uppercase opacity-80" style={{ fontSize: u(10), letterSpacing: '0.08em' }}>
          {sample.brand}
        </span>
        <span className="font-bold whitespace-pre-line" style={{ fontSize: u(26), lineHeight: 1.02 }}>
          {sample.headlineLines}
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
    <div className="absolute inset-0 overflow-hidden" style={{ background: BRAND.paper, color: BRAND.navy }}>
      <Picture style={{ left: '30%', top: '20%', width: '80%', height: '80%' }} />
      <div className="absolute flex flex-col items-start" style={{ left: u(18), top: u(24), gap: u(12) }}>
        <span className="font-bold uppercase" style={{ fontSize: u(10), letterSpacing: '0.09em' }}>
          {sample.brand}
        </span>
        <span className="font-bold whitespace-pre-line" style={{ fontSize: u(29), lineHeight: 1.02 }}>
          {sample.headlineLines}
        </span>
        <span className="font-mono" style={{ fontSize: u(16) }}>
          {sample.price}
        </span>
        <Cta text={sample.cta} height={30} dark />
      </div>
    </div>
  )
}

function BannerAd({ sample }: { sample: Sample }) {
  return (
    <div className="absolute inset-0" style={{ background: BRAND.paper }}>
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
