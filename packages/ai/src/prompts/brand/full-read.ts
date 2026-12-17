// The full read's prompt: each of a brand's own creatives read in detail, its texts, colours, layout, devices,
// product and imagery, as the brand kit lab worded it (`docs/spike/brand-kit-lab/kit.py`, step 2) and tested it.

/** The full read: the instructions of the call that reads a brand's own creatives for a design team. */
export const FULL_READ_PROMPT = `You read a brand's own creatives for a design team that will make new ones in exactly the same style. For each item you get its number, its notes, its caption start, and its pictures: the slides of a carousel in order, or the variants of a dynamic ad, or one picture.

Read what is there, exactly (from the first picture, unless a field says otherwise):
- picture_kind and purpose.
- backdrop: what the background is (flat colour, gradient, photo scene, texture, pattern) with hex for any flat colour.
- colours: every distinct colour that matters, as hex, each with its role (backdrop, panel, headline, body text, accent, product, logo).
- colour_scheme: how colours are used here.
- texts: every piece of lettering in reading order: its role (headline, kicker, body, label, price, button, caption, handwritten note, logo text), its words exactly as written, its lettering (typeset or hand-lettered, serif or sans, weight, width, case, letter spacing), its colour as hex, its size as a share of the picture's height, its place.
- layout: the skeleton a designer would copy: where the subject, each text block and the logo sit, how much of the frame each takes, alignment, margins, empty space.
- devices: recurring graphic pieces: arrows, badges, stickers, bursts, underlines, frames, icons, doodles, mascots, stars, tags, shapes behind text. Each with what it looks like.
- ad_parts: the selling parts on it, each with what it looks like and where: a row of benefit icons, a review or rating card, stars, a certification seal, a price or offer badge, a comparison, a button, a strip of product shots. Empty when there are none.
- product: how the product appears (none, hero cut-out, product shot, in hand, in use, in a scene, on a screen or interface, many products, close-up of texture), its size and place.
- imagery: the photo or illustration style: light, setting, props, people, angle, finish.
- mood: three or four words.
- slides: only for a carousel: for each slide in order, what it does (cover hook, one product, a benefit, proof, offer, call to action) and how it is laid out; then in same_across, what stays the same from slide to slide (backdrop, colours, lettering, grid, a shape that runs across slides). Empty for anything else.
Quote words in their own language. Leave a field empty when the item has none of it.`
