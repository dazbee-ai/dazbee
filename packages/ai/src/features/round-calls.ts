// Each call's place in a round and in more like this: the round's own calls, then the two planners' calls after them.

/** Each call's index in a round or more like this; a try-again's one draft is call 0. */
export const ROUND_CALL = { plan: 0, draft: (n: number) => 1 + n, referenceRead: 5 } as const

/** Each planner call's place in a round of the two planners, after the round's own calls. */
export const PLANNER_CALL = {
  strictIdea: 6,
  strictPicture: (n: number) => 7 + n,
  freeIdea: 9,
  freePicture: (n: number) => 10 + n,
  referenceFullRead: 12,
} as const
