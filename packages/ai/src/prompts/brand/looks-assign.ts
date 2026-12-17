// The assign call's prompt: each of a brand's designs put into one of its looks, told from the looks' example
// pictures, as the brand kit lab worded it (`docs/spike/brand-kit-lab/kit.py`, step 5) and tested it.

/** The assign call: the instructions of the call that sorts a brand's designs into its looks. */
export const LOOKS_ASSIGN_PROMPT = `You sort a brand's creatives into its visual styles. First come the styles: each with its name, what makes it, what tells it apart from its closest style, and three example pictures of it. Then the items to sort, each with its number and picture.

For each item, give the style it belongs to by its exact name, or "none" when it fits none: compare the item with each style's example pictures and pick the style whose examples are made the same way (kind of picture, layout, lettering, recurring pieces such as doodles, bands or benefit strips), whatever its product, topic, colours or how bright they are. fit: how well it fits, 1 (barely) to 3 (clearly).`
