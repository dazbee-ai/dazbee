// The UI's typefaces, served from our own files: Instrument Sans (variable width + weight) for UI
// and display text, DM Mono for numbers and technical labels, Noto Naskh Arabic for Arabic, which
// Instrument Sans doesn't draw. The latin faces take no metric fallback: next/font draws one in
// Arial, which would take Arabic from Noto.
import localFont from 'next/font/local'

const instrumentSans = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-standard-normal.woff2',
      weight: '400 700',
    },
    {
      path: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-ext-standard-normal.woff2',
      weight: '400 700',
    },
  ],
  variable: '--font-instrument-sans',
  display: 'swap',
  adjustFontFallback: false,
})

const dmMono = localFont({
  src: [
    { path: '../node_modules/@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2', weight: '400' },
    { path: '../node_modules/@fontsource/dm-mono/files/dm-mono-latin-ext-400-normal.woff2', weight: '400' },
    { path: '../node_modules/@fontsource/dm-mono/files/dm-mono-latin-500-normal.woff2', weight: '500' },
    { path: '../node_modules/@fontsource/dm-mono/files/dm-mono-latin-ext-500-normal.woff2', weight: '500' },
  ],
  variable: '--font-dm-mono',
  display: 'swap',
  adjustFontFallback: false,
})

const notoArabic = localFont({
  src: [
    { path: '../../../packages/fonts/files/NotoNaskhArabic-Regular.ttf', weight: '400' },
    { path: '../../../packages/fonts/files/NotoNaskhArabic-Bold.ttf', weight: '700' },
  ],
  variable: '--font-noto-arabic',
  display: 'swap',
})

export const fontVariables = [instrumentSans, dmMono, notoArabic].map((f) => f.variable).join(' ')
