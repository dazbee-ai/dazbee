// The UI's typefaces, served from our own files: Figtree (variable weight) for UI and headings,
// Inter (variable weight) as fallback for scripts Figtree lacks (Cyrillic, Greek, Vietnamese),
// JetBrains Mono (variable weight) for code and technical badges, and Noto Naskh Arabic for Arabic.
// The latin faces take no metric fallback: next/font draws one in Arial, which would take Arabic
// from Noto.
import localFont from 'next/font/local'

const figtree = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2',
      weight: '300 900',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource-variable/figtree/files/figtree-latin-ext-wght-normal.woff2',
      weight: '300 900',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-italic.woff2',
      weight: '300 900',
      style: 'italic',
    },
    {
      path: '../node_modules/@fontsource-variable/figtree/files/figtree-latin-ext-wght-italic.woff2',
      weight: '300 900',
      style: 'italic',
    },
  ],
  variable: '--font-figtree',
  display: 'swap',
  adjustFontFallback: false,
})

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

const jetbrainsMono = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
      weight: '100 800',
    },
    {
      path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2',
      weight: '100 800',
    },
  ],
  variable: '--font-jetbrains-mono',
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

export const fontVariables = [figtree, inter, jetbrainsMono, notoArabic].map((f) => f.variable).join(' ')
