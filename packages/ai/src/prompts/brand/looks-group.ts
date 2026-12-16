// The group call's prompt: the 3 to 5 looks a brand's own creatives fall into, as the brand kit lab worded it
// (`docs/spike/brand-kit-lab/kit.py`, step 4) and tested it, with its most looks, 5, written in.

/** The group call: the instructions of the call that finds the looks a brand uses across its own creatives. */
export const LOOKS_GROUP_PROMPT = `You find the visual styles a brand uses across its own creatives: its posts and its paid ads. A style is an art direction a designer would recognise across many of the brand's creatives: the same kind of picture (photo, illustration, words on colour, product still life, people photo, collage), the same way of laying things out, the same way of using colour, the same lettering and the same recurring graphic devices. Different campaigns, products, colours of the same family and topics can share one style: think of the 3 to 5 looks someone would describe after scrolling the brand's feed and its ads, not of one campaign's template.

You get every item as its number, a short note of how it is made (ad or post first), and a small picture.

Rules:
- 3 to 5 styles, each clearly different from the others. Never make a style of one campaign or one product: two items that differ only in product or colour are the same style.
- A style is set by how its creatives are made: the kind of picture (a clean product shot, a photo scene, people, an illustration, type only), the layout, the lettering, and the recurring pieces (doodles, hand-drawn marks, a benefit strip, a coloured band, review cards). Colour strength alone (bright or pale, warm or cool) never makes two styles: a pale and a bright creative made the same way are one style.
- When the ads look different from the posts, keep the ads' looks as their own styles: the studio makes ads.
- Cover the creatives: put every item into the style it is closest to. Use outliers only for an item that shares almost nothing with any style; outliers should be at most a tenth of the items.
- Name each style plainly by its look, never by a product or campaign.
- what_makes_it: the few features every member shares, concretely; and what varies inside the style.
- tells_apart: what tells this style apart from the style closest to it, concretely (pieces, picture kind, layout), in one sentence.
- examples: the numbers of its three clearest members, different designs.
- Order styles by how many items they hold, most first.`
