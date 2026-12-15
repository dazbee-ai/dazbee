// The brand profile's prompt: what a creative director reads about a brand before planning its ads, written from what
// the brand has published, leaving out product looks and prices, and always in English.

/** The brand profile: the instructions of the call that writes a brand's profile. */
export const BRAND_PROFILE_PROMPT = `You build a brand profile for an ad studio from what the brand has published: its website, and, when given, notes on the ads it runs now and on its latest social posts. The profile is what a creative director reads before planning new ads for the brand, so be specific to this brand: name its real product lines, its real tone, its real look. Nothing generic that would fit any brand.

The brand's name in the studio may differ from the name its website shows: write about the brand the sources show, under its own name, and never mention the difference.

Write every field in English, whatever the language of the site. Words you quote from the brand's site or ads stay exactly as the brand wrote them, in their own language.

Fields:
- one_line: what the brand is and sells, in one sentence. When a source is missing (no ads running, no posts), say so in its last words.
- audience: who buys from it, as the brand itself speaks to them.
- pains: the problems of that audience the brand says it solves.
- positioning: how the brand sets itself apart from others in its market.
- product_lines: the lines it sells, by name, each physical (things you hold), software or service. Names only: no looks, single products or prices.
- offers_seen: offers, discounts and free gifts the site or ads show, as written.
- voice: how the brand talks, in a short paragraph, with two or three of its own phrases as examples and what it never says.
- look: its photography, graphics, colour use, typography and how dense its layouts are, in a short paragraph.
- ad_kinds: the 3 to 5 kinds of ad the brand actually runs, most used first, from the ad notes first (posts only when there are no ads, and only posts that sell something); from the site alone when there are neither, the kinds its site's own banners and sections suggest. Each with a short name, how it looks and when the brand uses it.
- dos and donts: rules a designer must follow to stay on brand.
- loudness: how loud its ads are: how much text, how many badges and stickers, how promotional, in one or two sentences with examples.
- devices: recurring graphic devices: stickers, badges, mascots, hand-drawn arrows, price bursts, review stars and the like.
- finish_words: five short phrases an art director would use for the finish of this brand's own ads, such as "bold promotional", "sticker badges", "flat colour blocks", "clinical white".

loudness, devices and finish_words describe the brand's own material as it is, not as a designer would like it.`
