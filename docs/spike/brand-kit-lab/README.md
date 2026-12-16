# Brand kit and ad planner: the final version

This folder holds the brand kit and the ad planner as they stand after the lab's tests on 16 Dec. It is the reference to build into Dazbee. Each file is self-contained: no file reads another version's code.

| File | Step | Tested as |
|---|---|---|
| `collect.py` | 0. Collect a brand's site, Instagram picture posts, live Meta image ads, LinkedIn ads | the lab's `collect.py` |
| `kit.py` | 1–7. Build the brand kit: styles, the kinds inside each, the brand core | kit v5 |
| `plan.py` | Plan one round of four paid ads for a brief: 2 strict + 2 free, no check | mixed round v8m |
| `draw.py` | Draw the round's four ads | the lab's `draw.py`, single ads |
| `ai.py` | The one helper every model call goes through | the lab's `llm.py` |
| `logo.py` | The brand's logo as a PNG, from an SVG file, an SVG data address or a raster file; used by step 7 | added after the tests, see below |

It ran inside the lab, which kept each brand's collected data in `data/<slug>/` (not kept here, since it holds the brands' own pictures). `brands.py` lists the eight test brands and their briefs. The steps, in order:

```
python collect.py <slug>
python kit.py <slug>                      -> data/<slug>/final/kit.json
python plan.py <slug> [--briefs f.json]   -> data/<slug>/final/rounds/<name>/plan.json
python draw.py <slug> [--briefs f.json]   -> data/<slug>/final/rounds/<name>/drafts/ad1..4.png
```

`kit-page/kit.html` is the kit page prototype the owner chose: the looks as rows that open, with the scan playing on the same page. Its data is The Whole Truth's kit with each ad shown as a plain tile in its main colour. It is built with the prototype's own type and colours; the app's version uses the app's.

Every text call goes to the OpenAI Responses API, with keys from the environment.

## How every model call is made (`ai.py`)

- OpenAI Responses API. The system message holds the instructions. The user message holds the text, then each picture.
- A picture is sent as a JPEG data URL: shrunk to fit a square of `side` px, quality 85, with its own `detail` (low or high).
- A picture can carry a caption, sent as a text part just before it.
- The answer is JSON with a strict schema (`json_schema`, `strict: true`, every field required, no extra fields).
- `reasoning.effort` is set per call.
- Up to 6 calls run at once. A failed or unreadable answer is retried 3 times, waiting 10, 20 and 30 s.
- Every answer is saved to a cache file, so a rerun only makes the missing calls.
- Models: **gpt-6.1-terra** (the big model) and **gpt-6-luna** (the small one). Prices are taken from the app's `ai_prices`, plus OpenAI's 18% fee.

## 0. Collect (`collect.py`)

Paid scraping, no model calls. It writes `data/<slug>/collected.json` and the pictures.

- **Site:** Firecrawl scrape: markdown, links, branding, a screenshot.
- **Instagram:** ScrapeCreators, up to 20 pages of posts.
  - Picture posts only; reels are skipped.
  - From each post, up to 4 slides.
- **Meta:** ScrapeCreators ad library, the brand's page, every page of results up to 10.
  - Active image and meme ads only.
  - Copies of one ad (the same collation) count once.
  - Catalogue (DPA) ads are left out.
  - Each ad keeps its format, start date and days running.
- **LinkedIn:** for B2B brands, up to 30 ads.

Each item has these fields: `id`, `source` (instagram, meta, linkedin), `caption`, `files`, `carousel` (slide count), and depending on the source `days_running`, `format`, `title`, `cta`, `paid_partnership`, `coauthors`.

## 1–7. The kit (`kit.py`)

Every step's answer is saved under `data/<slug>/final/`.

| Step | Model, effort | One call takes | It answers |
|---|---|---|---|
| 1. screen | luna, low | 24 items: the first picture (512 px, low detail), notes, the caption's first 240 characters | each item's kind (own design, own photo, screenshot, co-branded, template, snapshot, other), keep or not, purpose |
| 2. read | luna, low | 3 kept items, each with up to 3 pictures (1024 px, high) | everything on the creative: backdrop, colours as hex, every text with its lettering and size, layout, devices, selling parts, product, imagery, mood, carousel slides |
| 3. families | terra, medium | all kept items at once, on numbered 4 × 5 grids (2048 px, high), each with its headline | which items are one design made again (another flavour, colour, size, words) |
| 4. group | terra, high | one picture per design (384 px, low) with a short note | 3 to 5 styles, each with what makes it, what tells it apart from its closest style, and 3 examples |
| 5. assign | terra, low | every style's 3 examples, then 12 designs to sort (512 px, high) | each design's style and how well it fits (1 to 3) |
| 6. cards | terra, medium | one style per call: its 12 clearest, most proven designs in full (1024 px, high) with their reads; repeated designs with 2 more versions; the rest small (384 px, low); the measured backdrop strengths | the style card, including the **kinds** inside the style |
| 7. core | terra, low | the site page, its branding and logo; the words of the paid ads (longest running first, up to 40) and of the posts (up to 50) | what the brand sells and to whom, its positioning, offers seen, voice with its own lines, how its ads talk, logo, brand colours |

### The logo (`logo.py`)

Step 7 attaches the site's logo as a PNG, saved once as `data/<slug>/logo.png`. `logo_png(url, dest)` makes that PNG from whatever the site scrape's `branding.logo` gives:

- **An SVG file** (`logo.svg`), found by its content type or by an `<svg` tag at the start, whatever the address asks for (a CDN query asking for webp still returns SVG).
- **An SVG inside the address**: `data:image/svg+xml;utf8,...` (URL-encoded) or `;base64,...`.
- **A raster file**: PNG, JPEG, WebP, GIF, or ICO (its largest size).

What it does with it:

1. **SVG is drawn with resvg** (Python `resvg_py`; for Node the same renderer is `@resvg/resvg-js`), at 1024 px on its longer side, **with system fonts off**, so a logo is drawn only from the bytes the site sent. A raster logo is scaled to the same 1024 px.
2. **It is trimmed** to its inked pixels.
3. **It is laid on a backdrop** with an 8% margin: **white**, or **near-black (#111)** when the logo's inked pixels are light. A white logo made for a dark header would otherwise vanish.
4. **When nothing is drawn, it returns None and the core step runs without a logo.** That covers a dead link, bytes that are no picture, and an SVG whose only content is text that isn't outlined into paths.

Checked on all eight brands: every one gives a readable PNG. Five sites serve SVG (Zerodha, Mokobara, Optus as a data address, The Whole Truth, Rocketlane), and those were not read before. Mokobara and Bombay Shaving have white logos and get the dark backdrop. The old code had flattened Bombay Shaving's white logo onto white, so the core step was shown a blank picture. A base64 SVG, an ICO file, a text-only SVG and a non-picture were also tried: the first two draw, the last two return None.

**Not yet tested with the models:** the eight tested kits' core step ran with the old logo handling, so the PNGs now attached for six brands have not yet been seen by the core step.

### Rules computed in code, not by a model

- **Weight:** a Meta ad counts `1 + min(days running, 180) / 45`. Anything else counts 1.
- **Designs:** each family is one design. Its lead is the heaviest version, and every other kept item is a design on its own.
- **Styles:** a style needs at least 3 designs.
- **Order:** members are sorted by fit × weight.
- **Shares:** `share`, `ad_share` and `post_share` are weighted shares among all designs, the ads and the posts.
- **Where used:** `posts only`, `ads only`, `mostly ads` (ad share at least twice the post share), `mostly posts` (the reverse), or `ads and posts`.
- **Backdrop strength,** from the backdrop hex in HLS:
  - pale tint: lightness above 0.85, or above 0.75 with saturation below 0.5;
  - deep: lightness below 0.3;
  - saturated: saturation above 0.55 and lightness between 0.35 and 0.7;
  - mid tone: anything else.

### kit.json

- `core`: `one_line`, `audience`, `positioning`, `product_lines`, `offers_seen`, `voice` (traits, how_it_writes, uses, never, own_lines), `ad_voice`, `logo`, `brand_colours`.
- `styles[]`, each with:
  - **Bookkeeping:** `name`, `what_makes_it`, `tells_apart`, counts (`designs`, `creatives`, `ads`, `posts`), shares (`share`, `ad_share`, `post_share`), `where_used`, `backdrop_strengths`, `longest_running_ad_days`, `examples` (design ids), `design_versions` (each design's lead, its versions, what varies).
  - **`kinds[]`:** `name`, `for_what`, `layout`, `pieces`, `designs` (ids).
  - **The card:** `look`, `used_for`, `picture_kind`, `colour_source` (the product, fixed brand colours, a set the brand rotates, the photo's scene), `colour_recipe` (most_common, items, other_ways), `colour_sets`, `lettering`, `devices`, `ad_parts`, `product`, `imagery`, `copy`, `logo`, `carousel`, `keep`, `avoid`, `image_description`.
- `counts`, `outliers`.

The planner also reads `reads.json`: the reading of every kept item, by id.

## The planner (`plan.py`)

The input is a brief: `words`, an optional `product` photo and optional `product_facts`. The strict planner runs first, because the free planner is told the strict ads. All calls use terra.

| Call | Effort | Takes | Writes |
|---|---|---|---|
| Strict idea | medium | brand core; a menu of every style and kind, listing every design with its id, ad or post, days run, purpose, headline; one sheet per style with every design as a labelled tile (1536 px, high); the product photo; the brief | the round's idea, and 2 ads: style, kind, the blueprint design's id, angle, every text to print |
| Strict picture ×2 | low | the blueprint picture and its reading, the style card (shared look), the colours line, the brief, the texts, the product photo when the ad shows it | the paragraph the image model draws: the blueprint's layout and look, with a new scene |
| Free idea | medium | brand core; the styles (look, use, copy habits, shares); the same sheets; the product photo; the brief; **the two strict ads** | 2 ads: style, direction (scene and layout), angle, every text |
| Free picture ×2 | low | the full style card, the 3 longest-run designs of the style (512 px, high), the colours line, the direction, the texts, the product photo when shown | the paragraph |

**Colours are written by code from the style's `colour_source`** (`strict_colours`, `free_colours`):

- **The product:** the strict ad keeps the blueprint's colour structure, with this product's colour; the free ad builds from the product's colour by the style's recipe.
- **A rotating set:** one of the style's sets.
- **The photo's scene:** the scene's own colours.
- **Fixed brand colours:** the brand's fixed colours.

**plan.json** holds `idea` and `ads[4]`. Each ad has `planner` (strict, free), `style`, `kind`, `blueprint`, `why`, `angle`, `colours`, `shows_product`, `texts`, `prompt`. A free ad also has `direction` and `shown`, the three designs it looked at.

## Drawing (`draw.py`)

- **Model:** `gpt-image-2.5-sunburst`, 1024 × 1024, medium quality, PNG.
- **An ad that shows the product** goes to `images/edits`, with the product photo attached and this sentence added: "The attached pictures are the advertiser's own: a product, a logo. Show each of them in the ad as it is: the same product, the same logo, the same colours. Do not redraw or restyle them."
- **Any other ad** goes to `images/generations` with its paragraph alone.

## Costs, measured on the API (16 Dec)

**Kit, families to core:** ₹10 (Sleepy Owl) to ₹52 (Minimalist).

| Brand | Kit cost |
|---|---|
| Zerodha | ₹23.78 |
| Mokobara | ₹22.96 |
| Optus | ₹25.00 |
| Bombay Shaving | ₹30.52 |
| The Whole Truth | ₹36.70 |
| Sleepy Owl | ₹10.13 |
| Minimalist | ₹52.33 |
| Rocketlane | ₹28.21 |

The style cards are about half to two thirds of the kit's cost.

**Screen and read** were not measured on the API. Priced from their token counts, they come to about ₹2 to ₹19 a brand.

**One round:**
- **Plan:** ₹4.67 on average, ₹4.04 to ₹5.64 over the 8 brands. These are the tested round's calls without its check.
- **Drawing:** four drafts at ₹2.30 each, ₹9.20. This is a fixed estimate, not read from each bill.
- **About ₹13.90 a round.**

## How this folder was checked

With no paid call, every request the final files make was compared with what the tested versions sent, for all eight brands. Each run used the tested runs' saved answers.

- **Kit:** families, group, assign, cards and core were identical to kit v5: 11 to 22 requests a brand. The resulting `kit.json` was identical too.
- **Planner:** the four idea and picture requests were identical to v8m: 6 a brand. The four paragraphs and product flags were identical too.
- **Drawing:** the four requests a brand were identical to `draw.py`.
- **Screen and read** were not exercised, because their answers were saved. Their prompts, schemas, batch sizes and code were compared and are equal to kit v5's.

## What this version does not do yet, or does differently from what was tested

1. **Screen and read wording.** The eight tested kits used screen and read answers made by kit v3's wording. Kit v5, and this file, use the neutral wording. Four lines differ, all examples only:
   - "product, pack, food" became "product, a device or screen, a service in use";
   - "pack shot" became "product shot", with "on a screen or interface" added.

   The neutral wording has not yet run fresh on a brand.
2. **Free ads have no "the product appears exactly once" rule.** The free planner was built before that rule was added to the strict one. Its prompt rules are the strict ones without that line.
3. **The free idea prompt still says "Let the four differ"** although it plans two. Its rules also speak of "the blueprint", which free ads don't have. Both were tested as they are.
4. **No check step.** Without it, a made-up claim can reach the drawing, such as Zerodha's "without gamification or push notifications", and so can an empty panel, as in Optus ad 1.
5. **Claims rule not added.** Numbers and product claims can come from the brand core, not only from the brief, for example Sleepy Owl's "5 brew packs, 15 cups".
6. **The product photo matters most.** Without one (Mokobara and Optus here), the product is made up.
7. **Not covered:** carousels are parked. Instagram is read to 20 pages, which for a reel-heavy brand reaches back only a few months.
8. **The model helper is the lab's own.** Production calls go through the app's sellers and cost log.
9. **The planner sends the strict idea's first two ads to the picture step,** and so does the free one. The tested version sent up to four and kept two; the models returned two every time.
10. **Never send a logo picture on its own to `images/edits`.** With a logo as the only attached picture, 11 of 12 test ads came out hazy, with glowing blurred text, whatever the logo's shape, backdrop or wording. With no picture, or with the product photo, ads are clean.
11. **The brief is one text here.** In the app it comes from the project's brief and the person's prompt; how the two feed the planner is decided when building it, then the planner is tuned against them.
