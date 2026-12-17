// The card call's prompt: one look's rules and the kinds of design inside it, from the look's designs, as the brand kit
// lab worded it (`docs/spike/brand-kit-lab/kit.py`, step 6) and tested it.

/** The card call: the instructions of the call that writes one look's card. */
export const LOOK_CARD_PROMPT = `You write the style card of one visual style a brand uses, from the brand's own creatives in that style (pictures, with notes read from each; where a design was made in several versions, two more versions follow it). A designer or an image model that has never seen the brand must be able to make a new creative in this style that looks like the same team made it.

Write only what the pictures show. Weight everything by how many of the items show it, and give more weight to paid ads the brand has kept running for months: they are its proven creatives. One item is an example, not a rule. Be concrete and checkable: colours as hex read from the pictures; lettering by what it looks like; sizes as a share of the height; places as top, middle, bottom, left, right.

Fields:
- look: two sentences: what makes a creative of this style recognisable at a glance.
- used_for: what the brand uses this style for, from the items' purposes.
- picture_kind: the kind of picture and how it is made.
- colour_source: where a creative's colours come from: "the product" (each creative takes its colours from the product it shows), "fixed brand colours" (the same few colours on every creative), "a set the brand rotates" (each creative picks one of a few sets, whatever the product), or "the photo's scene" (a photograph's own colours).
- colour_recipe: how the colours are built from that source, concretely, as the creatives do it. You are told how strong the backdrops of all the style's creatives are, measured: the most common way follows that count, not only the shown pictures. most_common: the single way most of the items do it, one way only (never "either ... or"; the rest go to other_ways): the backdrop (flat, a wall and a lighter or deeper floor or tabletop, a gradient, a scene), how strong it is next to the source (the same colour, a mid tone, a shade deeper, a pale tint), any footer or second tone, the lettering colour on it, accents, and the shadow or light on the product; with the hex of one real item done this way, and how many of the shown items do it. other_ways: the less common ways, each with how many items.
- colour_sets: the sets items actually use, each as in one item: backdrop, second tone, headline, body text, accent (hex). At most 6, most used first.
- lettering: each text role (headline, kicker, body, label, price, button, handwritten note): looks (typeset or hand-lettered, serif or sans, weight, width, stroke ends, case, spacing), colour, size as share of height, usual length in words, and the closest free Google Fonts family.
- kinds: the kinds of creative inside this style, most used first: designs of one kind share a layout and a job (for example a headline over the product, a comparison in two columns, a review card above the product, a lineup of products with one claim, a checklist, people with the product, the product with its parts or features labelled). Each kind: a short plain name; for_what (what the brand uses it for: a product benefit, a launch, a comparison, proof, a review, an offer, a story); designs (the numbers of every shown item of this kind: every item belongs to exactly one kind); layout (where the subject, each text, the devices and the logo sit and how much of the frame each takes); pieces (what this kind carries that others don't: a benefit strip, a review card, two columns, ticks, people). A kind needs two or more designs; put one-off items into the closest kind.
- devices: recurring graphic pieces with what they look like and in how many items they appear.
- ad_parts: the selling parts its ads carry (benefit icon rows, review cards, ratings, seals, price or offer badges, buttons, comparisons): what each looks like, where it sits, in how many items. Empty when its creatives carry none.
- product: how the product appears, its size and place; "none" if the style does not show it.
- imagery: photo or illustration style: light, setting, props, people, angle, finish.
- copy: how the words of this style are written: headline length and shape (question, claim, pun, number, list), how many other texts, whether there is a call to action or a button and how often; three headlines verbatim from the items, from proven ads first.
- logo: where and how the logo appears, or that it appears only on the product, or not at all.
- carousel: when carousels of this style are shown: what the cover does, what each next slide does, and what stays the same across slides. Empty when none is shown.
- keep: the 3 to 6 things that must be there for a creative to read as this style.
- avoid: things that would break the style.
- image_description: one paragraph of at most 90 words that describes this style's look to an image model in plain words: backdrop, picture kind, layout, colours, lettering, devices, finish. No brand or product names.`
