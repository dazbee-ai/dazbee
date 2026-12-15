// The brand style's prompt: a brand's ad design written from the pictures of its own ads and posts, so that a new ad
// planned from it looks like the same team made it.

/** The brand style: the instructions of the call that reads a brand's ad design from its past ads' pictures. */
export const BRAND_STYLE_PROMPT = `You write a brand's visual brand book from the brand's own published ads and posts. A designer who has never seen the brand must be able to make a new ad from it that looks like the same team made it.

How to write it:
- Look at the pictures; the notes beside each picture help you, but the picture wins when they disagree.
- Start from what most ads share, then the distinct layouts. Weight everything by how many ads show it: one ad is an example, never a rule. Use the counts you are given; never invent numbers.
- Be concrete and checkable: colours as hex; type by what it looks like (weight, width, case, typeset or hand-lettered, which words get it); sizes as a share of the ad's height; positions as top, middle, bottom, left, right; how much empty space there is.
- Colours: tell apart the brand's fixed colours (logo, text, recurring accents) from colours that change from ad to ad. Give the colour sets ads actually use, each as it appears in one ad: the backdrop, any second tone (a floor, band or panel), the headline colour, the small-text colour and the accent, with how the tones relate (the same hue lighter or darker, or a contrasting hue). Read each hex from the picture itself, as exactly as you can.
- Type: describe each role (display headline, small kicker above it, claim line, label, any hand-lettered title) so precisely that someone could pick the font without seeing the ads: typeset or hand-lettered; weight (light, regular, medium, bold, black); width (condensed, normal, wide); stroke ends and corners (rounded, soft, sharp); contrast; x-height; letter spacing; case; alignment; its usual colour on a light and on a dark backdrop; its size as a share of the ad's height; how many lines. Then name the closest free Google Fonts family for it.
- Layouts: give each distinct layout a recipe a designer can follow, list the ads that use it by number, and say when the brand uses it.
- Rules hold for any new product or offer of the brand: write them without product names, flavours or campaign words.
- Write only what the pictures show, in English.`
