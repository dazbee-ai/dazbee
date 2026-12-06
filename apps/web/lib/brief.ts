// The brand home's brief: the sizes it offers, the brief its form sends, the name of the design it opens, what it
// says of a round that didn't start, and the blank design a size starts.
import {
  type AiJobRefusal,
  type AiMode,
  blankDesign,
  type DesignInput,
  isAiSize,
  type KitPicks,
  MAX_REFERENCES,
  SIZE_LIMITS,
  SIZE_PRESETS,
  type SizePreset,
  type StartRound,
} from '@dazbee/schema'

import type { Messages } from '@/lib/i18n/index.ts'

/** The sizes offered on the brief, the everyday ones; the editor adds any other. */
export const BRIEF_SIZES = ['feed-square', 'feed-portrait', 'story', 'link-image'] as const

export type BriefSize = (typeof BRIEF_SIZES)[number]

/**
 * The 8 sizes a Home round can make (all within the AI's 1:3 to 3:1), each with the size of its slot
 * under the prompt box in mock px: its shape, at most 116 wide and 100 tall.
 */
export const STUDIO_FORMATS = [
  { id: 'social', width: 1080, height: 1350, previewW: 80, previewH: 100 },
  { id: 'ad', width: 1080, height: 1080, previewW: 100, previewH: 100 },
  { id: 'video', width: 1920, height: 1080, previewW: 116, previewH: 65 },
  { id: 'story', width: 1080, height: 1920, previewW: 56, previewH: 100 },
  { id: 'email', width: 600, height: 900, previewW: 67, previewH: 100 },
  { id: 'banner', width: 1200, height: 400, previewW: 116, previewH: 39 },
  { id: 'thumbnail', width: 1280, height: 720, previewW: 116, previewH: 65 },
  { id: 'print', width: 1240, height: 1754, previewW: 71, previewH: 100 },
] as const

export type StudioFormatId = (typeof STUDIO_FORMATS)[number]['id']

/** A size as the mocks write it: `1080×1350`. */
export const sizeText = (width: number, height: number) => `${width}×${height}`

/**
 * The custom size typed as `width` and `height`, or null when it isn't whole numbers of px a round
 * can make: each side within the size limits, and the shape within the AI's 1:3 to 3:1.
 */
export function customAiSize(width: string, height: string): { width: number; height: number } | null {
  const size = { width: Number(width.trim()), height: Number(height.trim()) }
  const side = (n: number) => Number.isInteger(n) && n >= SIZE_LIMITS.minSide && n <= SIZE_LIMITS.maxSide
  return side(size.width) && side(size.height) && isAiSize(size) ? size : null
}

/** The Home size a design of `width` × `height` is made in, or null when it is none of them. */
export function studioFormatOf(width: number, height: number): StudioFormatId | null {
  return STUDIO_FORMATS.find((item) => item.width === width && item.height === height)?.id ?? null
}

/** Maps a structured API refusal code to the key `refusedWords` translates. */
export function refusalKey(refusal: AiJobRefusal | null): string {
  switch (refusal) {
    case 'used-up':
      return 'usedUp'
    case 'stopped':
      return 'paused'
    case 'not-allowed':
      return 'notAllowed'
    case null:
      return 'notStarted'
  }
}

/** The longest name a brief gives its design, its first line cut short with "…". */
const NAME_LENGTH = 60

/**
 * A blank design in the sizes a brief picked: one page holding an empty, white frame per size, in
 * the presets' order, each placed by the frame rule so they stand in a row. With no size it knows,
 * one frame of the first brief size.
 */
export function briefDesign(name: string, sizeIds: string[], sizeName: (id: SizePreset['id']) => string): DesignInput {
  const picked = SIZE_PRESETS.filter((p) => sizeIds.includes(p.id))
  const presets = picked.length > 0 ? picked : SIZE_PRESETS.filter((p) => p.id === BRIEF_SIZES[0])
  return blankDesign(
    { designId: 'replaced-by-the-api', name },
    presets.map((preset) => ({ name: sizeName(preset.id), width: preset.width, height: preset.height })),
  )
}

/**
 * The brief a brand home's form sends: its words, pictures, reference design, one size, a speed, and the brand kit's
 * parts it uses, none when its kit is off.
 */
export function briefFromForm(
  form: FormData,
): Pick<StartRound, 'words' | 'pictures' | 'size' | 'mode' | 'reference' | 'kit'> {
  const preset =
    SIZE_PRESETS.find((p) => p.id === form.get('size') && (BRIEF_SIZES as readonly string[]).includes(p.id)) ??
    SIZE_PRESETS.find((p) => p.id === BRIEF_SIZES[0])
  const reference = String(form.get('reference') ?? '')
  const mode: AiMode = form.get('mode') === 'precise' ? 'precise' : 'fast'
  return {
    words: String(form.get('brief') ?? '').trim(),
    pictures: form.getAll('image').map(String).slice(0, MAX_REFERENCES),
    size: { width: preset?.width ?? 1080, height: preset?.height ?? 1080 },
    mode,
    ...(reference ? { reference: { designId: reference } } : {}),
    kit: form.get('kit') === 'on' ? kitPicksOf(form) : null,
  }
}

/** The kit's colours and fonts a form picked, by token, and whether it uses the kit's logo and voice. */
function kitPicksOf(form: FormData): KitPicks {
  return {
    colors: form.getAll('kitColor').map(String),
    fonts: form.getAll('kitFont').map(String),
    logo: form.get('kitLogo') !== null,
    voice: form.get('kitVoice') === 'on',
  }
}

/** The name of a brief's design: its first line, cut to 60 characters with "…"; empty for no words. */
export function designName(words: string): string {
  const line = words.split('\n')[0]?.trim() ?? ''
  return line.length > NAME_LENGTH ? `${line.slice(0, NAME_LENGTH - 1).trimEnd()}…` : line
}

/** What the brand home says of a round that didn't start, by the key it was sent back with; null for none it knows. */
export function refusedWords(key: string | undefined, t: Messages): string | null {
  const said = ['usedUp', 'paused', 'notAllowed', 'notStarted', 'noWords'] as const
  const known = said.find((s) => s === key)
  return known ? t.editor.brief[known] : null
}
