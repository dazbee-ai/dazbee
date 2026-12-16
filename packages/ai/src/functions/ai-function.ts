// The AI functions: each one's declaration by name, its presets, and what a preset runs with.
import { createHash } from 'node:crypto'

import { AI_FUNCTIONS, type AiFunction } from '@dazbee/schema'

import { adLibrary } from './ad-library.ts'
import { adRead } from './ad-read.ts'
import { brandCore } from './brand-core.ts'
import { brandProfile } from './brand-profile.ts'
import { brandStyle } from './brand-style.ts'
import { chatRouter } from './chat-router.ts'
import { designFamilies } from './design-families.ts'
import { draft } from './draft.ts'
import { fullRead } from './full-read.ts'
import { ideas } from './ideas.ts'
import { layerPlan } from './layer-plan.ts'
import { layerSplit } from './layer-split.ts'
import { linkedinAds } from './linkedin-ads.ts'
import { lookCard } from './look-card.ts'
import { looksAssign } from './looks-assign.ts'
import { looksGroup } from './looks-group.ts'
import { postPick } from './post-pick.ts'
import { posts } from './posts.ts'
import { reading } from './reading.ts'
import { referenceRead } from './reference-read.ts'
import { refineEdit } from './refine-edit.ts'
import { refinePlan } from './refine-plan.ts'
import { resize } from './resize.ts'
import { roundFreeIdea, roundFreePicture } from './round-free.ts'
import { roundPlan } from './round-plan.ts'
import { roundStrictIdea, roundStrictPicture } from './round-strict.ts'
import { screen } from './screen.ts'
import { shop } from './shop.ts'
import { siteScrape } from './site-scrape.ts'
import type { AiFunctionDef, Preset } from './types.ts'

/** Every AI function's declaration, by name; a test adds functions of its own. */
export const AI_FUNCTION_DEFS: Record<string, AiFunctionDef> = {
  'reference-read': referenceRead,
  'round-plan': roundPlan,
  draft,
  'refine-plan': refinePlan,
  'refine-edit': refineEdit,
  resize,
  'layer-plan': layerPlan,
  'layer-split': layerSplit,
  reading,
  'site-scrape': siteScrape,
  'brand-profile': brandProfile,
  'ad-library': adLibrary,
  posts,
  'linkedin-ads': linkedinAds,
  'ad-read': adRead,
  shop,
  'post-pick': postPick,
  screen,
  'full-read': fullRead,
  'design-families': designFamilies,
  'looks-group': looksGroup,
  'looks-assign': looksAssign,
  'look-card': lookCard,
  'brand-core': brandCore,
  'round-strict-idea': roundStrictIdea,
  'round-strict-picture': roundStrictPicture,
  'round-free-idea': roundFreeIdea,
  'round-free-picture': roundFreePicture,
  'brand-style': brandStyle,
  'chat-router': chatRouter,
  ideas,
} satisfies Record<AiFunction, AiFunctionDef>

/** Whether `name` is one of the AI functions, not a test's own. */
export function isAiFunction(name: string): name is AiFunction {
  return (AI_FUNCTIONS as readonly string[]).includes(name)
}

/** The AI function `name`'s declaration; fails for a name that is none. */
export function aiFunctionDef(name: string): AiFunctionDef {
  const def = Object.hasOwn(AI_FUNCTION_DEFS, name) ? AI_FUNCTION_DEFS[name] : undefined
  if (!def) throw new Error(`no AI function ${name}`)
  return def
}

/**
 * The AI function's default preset: the first it declares. A preset's name starts with a letter, so the order
 * its function declares its presets in is the order they are listed in.
 */
export function defaultPreset(fn: string): string {
  const [first] = Object.keys(aiFunctionDef(fn).presets)
  if (!first) throw new Error(`the AI function ${fn} has no preset`)
  return first
}

/** The AI function's preset `name`, or null when the code has no such function or no preset by that name. */
export function presetOf(fn: string, name: string): Preset | null {
  const presets = Object.hasOwn(AI_FUNCTION_DEFS, fn) ? AI_FUNCTION_DEFS[fn]?.presets : undefined
  return presets && Object.hasOwn(presets, name) ? (presets[name] ?? null) : null
}

/** The prompt a preset runs with: its own, or else its AI function's; none for a function that has no words. */
export function promptOf(fn: string, preset: Preset): string | undefined {
  return preset.prompt ?? aiFunctionDef(fn).prompt
}

/** The SHA-256 of the prompt a preset runs with, as hex; null for a function that has no words. */
export function promptHash(fn: string, preset: Preset): string | null {
  const prompt = promptOf(fn, preset)
  return prompt === undefined ? null : createHash('sha256').update(prompt).digest('hex')
}

/** The ceiling a preset's call is held to: its own, or else its AI function's; none for a call that isn't text. */
export function ceilingOf(fn: string, preset: Preset): number | undefined {
  return preset.ceiling ?? aiFunctionDef(fn).ceiling
}
