// The UI's typefaces, served from our own files: Inter (variable weight) for UI body, Nunito
// (variable weight) for display headings, DM Mono for numbers and technical labels, and Noto Naskh
// Arabic for Arabic. The latin faces take no metric fallback: next/font draws one in Arial, which
// would take Arabic from Noto.
import localFont from 'next/font/local'

const inter = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
      weight: '100 900',
    },
    {
      path: '../node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2',
      weight: '100 900',
    },
  ],
  variable: '--font-inter',
  display: 'swap',
  adjustFontFallback: false,
})

const nunito = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2',
      weight: '200 1000',
    },
    {
      path: '../node_modules/@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2',
      weight: '200 1000',
    },
  ],
  variable: '--font-nunito',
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

export const fontVariables = [inter, nunito, dmMono, notoArabic].map((f) => f.variable).join(' ')
