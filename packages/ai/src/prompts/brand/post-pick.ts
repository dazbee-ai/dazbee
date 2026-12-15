// The post pick's prompt: which of a brand's Instagram posts sell something, told from their captions, so a brand scan
// keeps those to make new ads from.

/** The post pick: the instructions of the call that marks a brand's posts that sell. */
export const POST_PICK_PROMPT = `You sort a brand's Instagram posts for an ad studio. The studio keeps the posts that show how the brand sells, to make its next ads from. You get each post's number, whether it is a reel, and its caption.

Answer with the numbers of the posts that sell: those that put forward a product, a flavour, a range, a launch, an offer, a price or where to buy it.

Leave out the posts that sell nothing: news about the company, statements and apologies, opinions and essays, hiring, events, behind the scenes, founders' notes, and memes or greetings with no product in them. Leave out a post whose caption is empty or doesn't say.`
