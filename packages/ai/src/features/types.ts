// What an AI feature declares: the calls it may make, in stages, and what each is built from. The runner, the hold,
// the wait and the estimate all read this one declaration.
import type { Db, Tx } from '@dazbee/db'
import type { AiFunction, CallInput, CallOutput, LayerSplitSize } from '@dazbee/schema'

import type { PictureFiles } from '../call.ts'
import type { JobEnd } from '../jobs.ts'
import type { SafeFetchSettings } from '../outside/safe-fetch.ts'

/**
 * What decides which calls a job makes, known from its input and, before it is asked for, from what the screen
 * knows: how many sizes or frames it works on, whether it has a reference ad, the size its layer splits run at, for
 * a job that splits layers, and whether a round is planned from the brand kit's looks.
 */
export interface Shape {
  count: number
  reference: boolean
  layerSize?: LayerSplitSize
  looks?: boolean
  /** For a round the kit's looks plan: how many of its ads the strict planner builds. */
  strictAds?: number
}

/**
 * What a feature's own pieces run on: the database, the workspace's originals, the workspace, and how the safe fetch
 * reaches outside sites.
 */
export interface FeatureRun {
  db: Db
  /** The job the feature runs as. */
  job: string
  files: PictureFiles
  workspace: string
  outside: SafeFetchSettings
}

/** What a call is built from. */
export interface Built<Input, Loaded> {
  input: Input
  /** What the feature loaded before its first call. */
  loaded: Loaded
  /** The output of each earlier call that delivered, by call index. */
  answers: ReadonlyMap<number, CallOutput>
  /** The prompt and the model of the preset the call runs with. */
  prompt: string
  model: string
}

/** What a feature's `kept` reads beside the output: what it loaded, and every output kept so far, by call index. */
export interface Kept<Loaded> {
  loaded: Loaded
  answers: ReadonlyMap<number, CallOutput>
}

/** One call an AI feature may make. */
export interface FeatureCall<Input, Loaded> {
  /** Its place in the job, the same on every run. */
  index: number
  fn: AiFunction
  /** Whether the job stands on it: the job fails when the call does, or when its answer can't be used. */
  standsOn?: boolean
  /** Why the answer of a call the job stands on can't be used, or null when it can. */
  unusable?(output: CallOutput): string | null
  /** The call's input, or null for a call that is not made. */
  build(from: Built<Input, Loaded>): CallInput | null
  /** The input its hold is worked out from, for a call whose charge depends on its input. */
  held?(shape: Shape): CallInput
}

/** An AI feature: what a person asks the AI for in one go, as the calls it may make, in stages. */
export interface AiFeatureDef<Input, Loaded = undefined> {
  /** The job's shape, from its input. */
  shape(input: Input): Shape
  /** Its stages for a shape: a stage's calls are made side by side, and the next stage starts when they end. */
  stages(shape: Shape): FeatureCall<Input, Loaded>[][]
  /** Throws for a job that can't be saved. */
  check?(db: Db | Tx, workspace: string, input: Input): Promise<void>
  /** What it loads before its first call, or how the job ends when it can't. */
  load?(on: FeatureRun, input: Input): Promise<{ loaded: Loaded } | { end: JobEnd }>
  /** What its pictures are named. */
  name(on: FeatureRun, input: Input, loaded: Loaded): Promise<string> | string
  /**
   * What it writes once a call's output is kept, before the next stage's calls are built: from the output, what the
   * feature loaded, which it may add to for the calls still to build, and every output kept so far.
   */
  kept?(on: FeatureRun, input: Input, index: number, output: CallOutput, run: Kept<Loaded>): Promise<void>
  /**
   * What it writes once a stage's calls end, made or not, before the next stage's calls are built: from the places of
   * the stage's calls, what the feature loaded, which it may add to for the calls still to build, and every output
   * kept so far. Never after a stage whose failed call the job stands on.
   */
  staged?(on: FeatureRun, input: Input, calls: readonly number[], run: Kept<Loaded>): Promise<void>
  /**
   * What it writes once its calls end, from every output kept: when the job is done, and when it fails on a call it
   * stands on; never when the attempt is stopped.
   */
  finished?(on: FeatureRun, input: Input, answers: ReadonlyMap<number, CallOutput>, loaded: Loaded): Promise<void>
}
