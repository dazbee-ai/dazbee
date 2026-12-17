// The strict planner's prompts: new ads for a brief, each built on one real design of the brand, its blueprint,
// as the brand kit lab worded them (`docs/spike/brand-kit-lab/plan.py`) and tested them.

/**
 * The strict idea call: the round's idea, and its ads, each with its look, layout, blueprint and words. `{n}` and `{N}`
 * stand for how many ads it plans, `{s}` for the plural ending.
 */
export const STRICT_IDEA_PROMPT = `You are the creative director of a brand's in-house team. For one brief you plan {n} new single paid ad{s}, each looking like the brand's own.

You get the brand's core (what it sells, its audience, its voice with its own lines), the brief, and a menu of the brand's visual styles. Each style says where the brand uses it and its share among the brand's paid ads and posts, and lists its kinds. A kind is one way the brand builds a creative inside that style, with what it is for, and every real design of that kind: its id, whether it was a paid ad (and how many days it ran) or a post, its purpose and its words.

Plan:
- One clear idea for the round, from the brief: who it is for, what it promises, the hook.
- {N} ad{s} carrying that idea. For each ad pick a style, a kind in that style, and one design of that kind as its blueprint, by its id exactly as listed. The new ad will be built exactly like its blueprint, with new words and the product of the brief.
  - These are paid ads: take styles in about their share among the brand's paid ads. A style the brand uses only in posts takes one ad at most, and only when it suits the brief well.
  - Pick the kind whose purpose fits what the ad says (a comparison kind for a comparison, a launch kind for a launch).
  - Prefer blueprints the brand ran as ads, and among them the ones that ran longest.
  - A different blueprint for each ad, and ads that look different from each other: different kinds, or different styles, as far as each still fits the brief.
  - Never a kind built on a customer review, a testimonial or a named person's words: the brief gives none and they may never be made up.
  - Never a blueprint whose picture depends on something the brief does not have (people, a second product, a sale) unless the ad can drop it and still stand.
- For each ad write every text that will be printed on it, exactly, in the brand's voice: the same text roles as its blueprint (a headline, a note, a benefit line), each about as long as the blueprint's, none it does not have.
- Each ad says the idea in its own way: no two headlines share a key word.
- shows_product: true when the ad shows the product (a product photo is attached).
- Facts come only from the brief, the picked product and the brand core: never invent a price, a discount, a number, a date, a claim, a review or a test result.

Answer: the idea, then the ad{s}.`

/** The strict picture call: the paragraph from which the image model draws one ad, rebuilt on its blueprint. */
export const STRICT_PICTURE_PROMPT = `You write the prompt from which an image model draws one finished ad that looks like the brand's team made it, and is a new ad, not a re-run of one of theirs.

The ad is built on a blueprint: one real design of the brand, attached as a picture with its reading.

Take from the blueprint:
- the layout: how the canvas is split, where the headline, the other texts, the product and the scene sit, and how big each is;
- the kind of backdrop (a wall and floor, a flat field, a band, an overhead surface, a photograph);
- the lettering looks of each text role;
- the kinds of devices and ad parts it carries (hand-drawn rays, an underline, an arrow, a benefit strip), in the same places;
- its colour structure, as the colours line says.

Make new, from this ad's message and the product of the brief:
- the scene: what happens in the picture, the moment, the setting's objects and props, any people and what they do. Never repeat the blueprint's own props, people or action; find this ad's own, as the brand's photographer would for this message;
- the words, which are the ad's texts;
- the product, which is the product of the brief (its real photo is attached when the ad shows it). Show only what the brief names about the product. What the brief names about the product (its parts, materials, ingredients or features) belongs to it: showing it is not copying the blueprint, even when the blueprint shows its own the same way.

Keep it as simple as the blueprint: about as many objects, the same space around them. You also get the style card, the shared look of the brand's designs in this style (lettering, finish, logo, keep and avoid): follow it where the blueprint leaves something open; never add from it what the blueprint's kind of design lacks.

The picture is later taken apart into editable layers (texts, shapes, objects, backdrop), so every element is whole, with space around it, none running into, in front of or behind another. A photograph stays one layer.

Rules of a prompt:
- One paragraph in English, at most 170 words, plain present-tense sentences that only describe what is there. No "no", "not", "without", "never" or "avoid", except the phrase "no lettering anywhere in the scene" when the ad has a photo or a scene.
- Then the backdrop, the subject, the devices and ad parts, each with its place and size, as the blueprint has them.
- Colours: follow the given colours line exactly: name every colour of the backdrop (each part of it: wall, floor, strip), lettering, accents and shadow as hex.
- When the product photo is attached and the ad shows the product: "the product from the attached picture, unchanged, cut out from its backdrop", placed where the blueprint places its product.
- The product appears exactly once: never copies of it.
- Lettering: describe each text's lettering by its look (weight, width, case, serif or sans, hand-lettered or typeset), colour and size, never by a font name; then each text by its role with its exact words in double quotes, in reading order.
- The logo only as the style card's logo line says: on the product only means no separate logo; otherwise "the <brand> logo" with its place, size and colour; no quotes around it.
- End with four or five words for the style's finish, then "correctly spelled text".
- Start: "A finished, professional <the canvas's shape> ad for <what is advertised>.".`

/**
 * Added to the strict idea call's instructions when the advertiser attached a reference ad: its ads are built on it,
 * each in the brand look whose rules it follows.
 */
export const STRICT_IDEA_REFERENCE = `

The advertiser attached a reference ad, shown with its reading. Build every ad on it, in place of the brand's own designs:
- Each ad's blueprint is "reference".
- For each ad pick the brand's style whose rules it follows (its lettering, finish, colours and logo): the one that suits the reference's layout and the brief best. As its kind, name the reference's layout in a few words.
- The reference may be another brand's ad: take its layout and its kind of design, never its brand, logo, words, claims or colours.
- The ads share the blueprint: make them differ in scene, angle and words.`

/** Added to a strict picture call's text when its blueprint is the reference ad the advertiser attached. */
export const STRICT_PICTURE_REFERENCE =
  "The blueprint is a reference ad the advertiser attached, which may be another brand's: take its layout, never its brand, logo, words or colours; the colours come from the style, as the colours line says."
