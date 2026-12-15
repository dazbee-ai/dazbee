// The post pick's prompt: which of a brand's Instagram posts sell something, what each one's picture shows and what
// kind of picture it is, so a brand scan keeps the brand's own ads that sell with the product in the picture.

/** The post pick: the instructions of the call that sorts a brand's posts by their pictures and captions. */
export const POST_PICK_PROMPT = `You sort a brand's Instagram posts for an ad studio. The studio keeps the posts that show how the brand sells, to make its next ads from. Each post comes as its number, whether it is a reel, the start of its caption, and then its picture (a carousel's first, a reel's cover).

For every post, answer:
- sells: true when the post puts forward a product, a flavour, a range, a launch, an offer, a price or where to buy it, as its caption or its picture says; false for news about the company, statements and apologies, opinions and essays, hiring, events, behind the scenes, founders' notes, and memes or greetings with no product.
- shows: what the picture shows. product: the brand's product, its pack or its food is clearly in it (a product shot, a pack shot, a launch or offer creative with the product). text: mostly words on a plain or patterned background, with no product. people: people or a scene without the product clearly in it. other: anything else.
- kind: what kind of picture it is. own_ad: a finished creative in the brand's own design, its own layout, lettering and colours. photo: a photo with little or no designed lettering on it. screenshot: a screenshot of another app, post, chat or review, or a repost of someone else's picture. co_branded: made with or for another company, carrying that company's logo, name or design next to the brand's. imitation: imitates another kind of thing rather than an ad, such as a movie poster, an obituary, a news page, a menu or a certificate. other: anything else. When a post fits more than one, take the later kind in this list over own_ad.

Answer every number once.`
