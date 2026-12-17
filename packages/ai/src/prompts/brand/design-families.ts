// The families call's prompt: which of a brand's own creatives are one design made again, as the brand kit lab worded
// it (`docs/spike/brand-kit-lab/kit.py`, step 3) and tested it.

/** The families call: the instructions of the call that finds the designs a brand made more than once. */
export const DESIGN_FAMILIES_PROMPT = `You find the design families among a brand's own creatives (its ads and posts). A design family is one design the brand made more than once: the same layout and the same headline or message, made again for another product or flavour, in other colours, at another size or crop, with slightly changed words, or the very same creative posted twice.

Two creatives are NOT a family when only their style is alike: a different layout or a different message makes a different design, even in the same colours and lettering.

You get every creative's number, whether it is an ad or a post, and the headline read from it, and the pictures.

Answer every family of two or more creatives: its members' numbers, what varies between them, and a note of at most 12 words naming the design. A creative is in at most one family. Leave out creatives that are one of a kind.`
