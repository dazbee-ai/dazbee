// Each call's place in a round and in more like this: the round's own calls, then the two planners' calls after them.

/** Each call's index in a round or more like this; a try-again's one draft is call 0. */
export const ROUND_CALL = { plan: 0, draft: (n: number) => 1 + n, referenceRead: 5 } as const

/**
 * Each planner call's place in a round of the two planners, after the round's own calls: a planner's first two
 * pictures, then the reference ad's full read, then the third strict and the third and fourth free pictures.
 */
export const PLANNER_CALL = {
  strictIdea: 6,
  strictPicture: (n: number) => (n < 2 ? 7 + n : 13),
  freeIdea: 9,
  freePicture: (n: number) => (n < 2 ? 10 + n : 12 + n),
  referenceFullRead: 12,
} as const
