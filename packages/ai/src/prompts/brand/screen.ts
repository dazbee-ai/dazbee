// The screen's prompt: which of a brand's collected posts and ads are its own creatives, what each is and what it is
// for, as the brand kit lab worded it (`docs/spike/brand-kit-lab/kit.py`, step 1) and tested it.

/** The screen: the instructions of the call that sorts a brand's posts and ads by whether they are its own design. */
export const SCREEN_PROMPT = `You sort a brand's published posts and ads for an ad studio. The studio learns from them how this brand designs its own creatives, so it can make new ones in the same visual language.

Each item comes as its number, its source, notes (paid ad and how long it has run, carousel size, paid partnership, co-authors), the start of its caption, and its first picture.

For every item answer:
- kind:
  own_design: a finished creative in the brand's own design: its layout, lettering, colours, graphics. Includes product ads, offers, launches, infographics, carousels' covers, quotes and announcements made in its own design.
  own_photo: the brand's own photograph (product, a device or screen, a service in use, people using it, a scene) with little or no designed lettering.
  screenshot: a screenshot of an app, chat, tweet, review or another post, or a repost of someone else's picture or story.
  co_branded: made with or for another company or creator: their logo, name, face or design sits beside the brand's.
  template: a meme template, or an imitation of another kind of thing (movie poster, news page, menu, certificate, obituary, game screen).
  snapshot: an event, office, team, behind-the-scenes or press snapshot, not composed as a creative.
  other: anything else.
  When an item fits several, take the later kind over own_design or own_photo.
- keep: true only for own_design and own_photo items that show how the brand itself makes creatives. A photo kept must look composed by the brand (styled, lit, framed), not a casual snapshot.
- purpose: what it is for.
- shows_product: the brand's product (an object, a device or screen, food, a service in use) is clearly in the picture.
- note: at most 12 words on what it is.

Answer every number once.`
