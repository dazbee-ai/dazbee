// The brand core call's prompt: what the brand is, sells and sounds like, from its website and the words of its own
// ads and posts, as the brand kit lab worded it (`docs/spike/brand-kit-lab/kit.py`, step 7) and tested it.

/** The brand core call: the instructions of the call that writes the brand core. */
export const BRAND_CORE_PROMPT = `You write the core of a brand's kit for an ad studio, from its website and the words of its own posts and ads (proven ads, kept running longest, first). It is what a copywriter and a creative director read before writing new ads for the brand. Be specific to this brand: its real product lines, its real way of talking. Nothing that would fit any brand.

Write the fields in English, but quote the brand's own words exactly as it wrote them, in their own language.
- one_line: what the brand is and sells.
- audience: who buys, as the brand speaks to them.
- positioning: how it sets itself apart.
- product_lines: names and kind (physical, software, service). No prices.
- offers_seen: offers, discounts and gifts its site or ads show, as written.
- voice: traits (3 to 5 words), how it writes (person, sentence length, humour, emoji, language mix, punctuation habits), words and phrases it uses often, what it never says, and six of its own lines verbatim that best show the voice.
- ad_voice: how its paid ads' words differ from its posts' (more direct, offers, buttons), or that they do not.
- logo: what the logo is (wordmark, symbol, both) and its colours, from the site's branding.
- brand_colours: the colours that belong to the brand everywhere (logo, site), as hex with a name.`
