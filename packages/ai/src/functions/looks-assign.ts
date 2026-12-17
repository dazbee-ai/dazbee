// The assign call: each of a brand's designs put into one of its looks, told from three example pictures of each
// look, 12 designs a call, every picture at 512 px in high detail, as the brand kit lab sorted them. It is free to
// the workspace: the call log keeps what it really cost.
import { answerSchema, type CallInput, type CallOutput, LooksAssignAnswer } from '@dazbee/schema'

import { LOOKS_ASSIGN_PROMPT } from '../prompts/brand/looks-assign.ts'
import type { AiFunctionDef } from './types.ts'

/** How many designs one assign call sorts. */
export const DESIGNS_AN_ASSIGN = 12

/** How many example pictures of each look an assign call is shown. */
export const EXAMPLES_A_LOOK = 3

/** The side and detail every picture is sent at. */
const ASSIGN_VIEW = { side: 512, detail: 'high' } as const

/** A look the assign call sorts into: its name, what makes it, what tells it apart, and its examples' stored pictures. */
export interface LookToSort {
  name: string
  whatMakesIt: string
  tellsApart: string
  examples: readonly string[]
}

/** Where the assign call puts a design: its look's name as the group call gave it, and how well it fits, 1 to 3. */
export interface Placed {
  look: string
  fit: number
}

export const looksAssign: AiFunctionDef = {
  kind: 'text',
  prompt: LOOKS_ASSIGN_PROMPT,
  answer: LooksAssignAnswer,
  ceiling: 6000,
  presets: {
    // Up to 15 example pictures and 12 designs at 512 px in high detail, about 9,000 tokens in and 600 out.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 2_000_000n, seconds: 40 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The assign call of the brand `brand`'s designs whose stored pictures are `designs`, numbered from 1 in their order,
 * into `looks`: each look's words, then its examples, then the designs to sort. A look with no examples is told in the
 * call's words.
 */
export function assignCall(
  brand: string,
  looks: readonly LookToSort[],
  designs: readonly string[],
  instructions: string,
): CallInput {
  const described = (look: LookToSort) =>
    `Style "${look.name}": ${look.whatMakesIt} Tells it apart: ${look.tellsApart} Its examples follow.`
  const shown = looks.flatMap((look) =>
    look.examples.slice(0, EXAMPLES_A_LOOK).map((picture, i) => ({
      picture,
      label: i === 0 ? `${described(look)}\nAn example of "${look.name}"` : `An example of "${look.name}"`,
    })),
  )
  const unshown = looks.filter((look) => look.examples.length === 0).map(described)
  const pictures = [...shown.map((each) => each.picture), ...designs]
  return {
    kind: 'text',
    instructions,
    prompt: [`Brand: ${brand}. ${looks.length} styles, then ${designs.length} items to sort.`, ...unshown].join('\n'),
    pictures,
    labels: [...shown.map((each) => each.label), ...designs.map((_, i) => `Item ${i + 1} to sort`)],
    views: pictures.map(() => ASSIGN_VIEW),
    schema: answerSchema(LooksAssignAnswer),
  }
}

/**
 * Where the answer puts each of `count` designs, by its number in the call: a look of `looks` named as the answer
 * names it, whatever its case, with its fit held to 1 to 3; a design put in none, or in a look not among them, left out.
 */
export function placedOf(output: CallOutput | undefined, count: number, looks: readonly string[]): Map<number, Placed> {
  if (output?.kind !== 'text') return new Map()
  const answer = LooksAssignAnswer.safeParse(output.json)
  if (!answer.success) return new Map()
  const names = new Map(looks.map((look) => [look.toLowerCase(), look]))
  return new Map(
    answer.data.items.flatMap(({ n, style, fit }) => {
      const look = names.get(style.toLowerCase())
      return look && n >= 1 && n <= count ? [[n, { look, fit: Math.min(3, Math.max(1, fit)) }] as const] : []
    }),
  )
}
