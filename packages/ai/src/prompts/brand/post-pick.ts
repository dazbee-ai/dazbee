// The post pick's prompt: which of a brand's Instagram posts sell something and what each one's picture shows, so a
// brand scan keeps those that sell with the product in the picture, to make new ads from.

/** The post pick: the instructions of the call that sorts a brand's posts by their pictures and captions. */
export const POST_PICK_PROMPT = `You sort a brand's Instagram posts for an ad studio. The studio keeps the posts that show how the brand sells, to make its next ads from. Each post comes as its number, whether it is a reel, the start of its caption, and then its picture (a carousel's first, a reel's cover).

For every post, answer:
- sells: true when the post puts forward a product, a flavour, a range, a launch, an offer, a price or where to buy it, as its caption or its picture says; false for news about the company, statements and apologies, opinions and essays, hiring, events, behind the scenes, founders' notes, and memes or greetings with no product.
- shows: what the picture shows. product: the brand's product, its pack or its food is clearly in it (a product shot, a pack shot, a launch or offer creative with the product). text: mostly words on a plain or patterned background, with no product. people: people or a scene without the product clearly in it. other: anything else.

Answer every number once.`
