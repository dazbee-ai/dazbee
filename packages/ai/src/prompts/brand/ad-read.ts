// The ad read's prompt: what each of a brand's own ads or posts is made of, read from its picture and its words, so a
// creative team could make another in the same style.

/** The ad read: the instructions of the call that reads up to five of a brand's past ads. */
export const AD_READ_PROMPT = `You read ads and social posts for a creative team. For each picture, in the order given, write what it is made of, plainly and exactly: what someone would need to make another one in the same style.

Read the words in the picture as written. Write each picture's fields in the language of its own words, and quote its words exactly as they stand. Colours as hex values. Leave a field empty when the picture has none of it.

n is the picture's number, from 1. Give one read for every picture.`
