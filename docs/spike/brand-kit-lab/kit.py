"""The brand kit: a brand's visual styles, the kinds inside each, and its core, learned from its own posts and ads.

The final kit, for implementation: the lab's kit v5 in one file (its families step, from v4/families.py, is inlined).
Reads data/<slug>/collected.json (final/collect.py) and site.json; writes data/<slug>/final/kit.json.

Steps, each cached under data/<slug>/final/ (a rerun makes only the missing calls):
  1. screen    which items are the brand's own creatives          luna,  low,    24 items a call, 1st picture 512 px low detail
  2. read      each kept item in detail                           luna,  low,    3 items a call, up to 3 pictures each, 1024 px high
  3. families  which kept creatives are one design made again     terra, medium, 1 call, numbered 4 x 5 grids, 2048 px high
  4. group     3 to 5 styles over the designs                     terra, high,   1 call, every design 384 px low
  5. assign    every design into a style, by example pictures     terra, low,    12 designs a call, 512 px high
  6. cards     one card per style, with the kinds inside it       terra, medium, 1 call a style, 12 designs high + the rest low
  7. core      what the brand sells, who for, its voice, its logo terra, low,    1 call, text + the site's logo

usage: python final/kit.py slug [slug ...]   -> data/<slug>/final/kit.json
"""
import asyncio
import collections
import colorsys
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ai import B, LOG, N, S, arr, ask, enum, obj  # noqa: E402
from brands import BY_SLUG  # noqa: E402
from logo import logo_png  # noqa: E402

V = "final"
LUNA, TERRA = "gpt-6-luna", "gpt-6.1-terra"
SCREEN_BATCH, READ_BATCH, ASSIGN_BATCH = 24, 3, 12
CARD_PICTURES, MAX_STYLES, MIN_MEMBERS = 12, 5, 3
GRID_COLS, GRID_ROWS, TILE_W, TILE_H = 4, 5, 300, 375  # the families step's numbered grids

PURPOSES = ["launch", "offer", "product benefit", "how to use", "education", "social proof", "brand story",
            "engagement", "festive or moment", "announcement", "other"]
PICTURE_KINDS = ["studio product photo", "lifestyle photo", "people photo", "phone or ugc photo", "illustration",
                 "flat graphic", "infographic", "words only", "photo with graphics", "3d render", "app screens", "collage"]


def weight(item):
    """How much an item counts: a Meta ad by how long the brand has kept it running, anything else 1."""
    if item["source"] == "meta":
        return 1 + min(item.get("days_running") or 0, 180) / 45
    return 1.0


def designs_of(kept, fams):
    """Designs: each family, and each kept creative in none. A design's lead is its heaviest (longest-running) version."""
    by_id = {it["id"]: it for it in kept}
    out, seen = [], set()
    for f in fams:
        its = [by_id[i] for i in f["items"] if i in by_id and i not in seen]
        if not its:
            continue
        seen.update(it["id"] for it in its)
        its.sort(key=lambda it: -weight(it))
        out.append({"lead": its[0], "items": its, "varies": f["varies"], "note": f["note"]})
    out += [{"lead": it, "items": [it], "varies": [], "note": ""} for it in kept if it["id"] not in seen]
    return out


def made(design):
    n = len(design["items"])
    return f"made {n} times ({', '.join(design['varies'])})" if n > 1 else ""


def strength(hex_):
    """How strong a backdrop colour is: pale tint, mid tone, saturated or deep (from its lightness and saturation)."""
    h = hex_.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    _, light, sat = colorsys.rgb_to_hls(r, g, b)
    if light > 0.85 or (light > 0.75 and sat < 0.5):
        return "pale tint"
    if light < 0.3:
        return "deep"
    return "saturated" if sat > 0.55 and 0.35 <= light <= 0.7 else "mid tone"


def backdrop_strengths(members, reads):
    """Counts of each member's backdrop strength, from the backdrop colour its read names."""
    counts = collections.Counter()
    for it in members:
        r = reads[it["id"]]
        hexes = [c["hex"] for c in r["colours"] if "backdrop" in c["role"].lower()] or re.findall(r"#[0-9A-Fa-f]{6}", r["backdrop"])
        counts[strength(hexes[0]) if hexes else "a photo"] += 1
    return dict(counts.most_common())


def is_carousel(item):
    return item.get("carousel", 0) > 1 and len(item["files"]) > 1


def notes_of(item):
    bits = []
    if item["source"] == "meta":
        fmt = {"DCO": "dynamic ad (Meta mixes the brand's pictures and texts)", "CAROUSEL": "carousel ad", "IMAGE": "single image ad"}
        bits.append(f"paid Meta {fmt.get(item.get('format'), 'ad')}, running {item.get('days_running')} days")
    if item["source"] == "linkedin":
        bits.append("paid LinkedIn ad")
    if is_carousel(item):
        bits.append(f"carousel of {item['carousel']}")
    if item.get("paid_partnership"):
        bits.append("paid partnership")
    if item.get("coauthors"):
        bits.append("co-authors: " + ", ".join(item["coauthors"]))
    if item.get("title"):
        bits.append(f"ad title: {item['title']}")
    if item.get("cta"):
        bits.append(f"button: {item['cta']}")
    return "; ".join(bits) or "none"


def chunks(seq, n):
    return [seq[i:i + n] for i in range(0, len(seq), n)]


def cached(path):
    return json.load(open(path, encoding="utf-8")) if path.exists() else None


def by_number(batches, answers, key="items"):
    """Maps each batch's numbered answers back to item ids."""
    out = {}
    for batch, ans in zip(batches, answers):
        for a in ans[key]:
            if 1 <= a["n"] <= len(batch):
                out[batch[a["n"] - 1]["id"]] = {k: v for k, v in a.items() if k != "n"}
    return out


# 1. screen -----------------------------------------------------------------------------------------------------------

SCREEN_SYS = """You sort a brand's published posts and ads for an ad studio. The studio learns from them how this brand designs its own creatives, so it can make new ones in the same visual language.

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

Answer every number once."""

SCREEN_SCHEMA = obj(items=arr(obj(
    n=N,
    kind=enum("own_design", "own_photo", "screenshot", "co_branded", "template", "snapshot", "other"),
    keep=B,
    purpose=enum(*PURPOSES),
    shows_product=B,
    note=S,
)))


async def screen(d, brand, items):
    out = d / V / "screen.json"
    if (got := cached(out)) is not None:
        return got
    batches = chunks(items, SCREEN_BATCH)
    jobs = []
    for k, batch in enumerate(batches):
        pics = [(f"Item {i + 1} ({it['source']}). Notes: {notes_of(it)}. Caption: {it['caption'][:240]!r}", d / it["files"][0])
                for i, it in enumerate(batch)]
        jobs.append(ask(f"{brand['slug']} {V} screen {k}", LUNA, SCREEN_SYS, f"Brand: {brand['name']}. {len(batch)} items.",
                        SCREEN_SCHEMA, pics, detail="low", side=512, cache=d / V / "calls" / f"screen_{k}.json"))
    result = by_number(batches, await asyncio.gather(*jobs))
    json.dump(result, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return result


# 2. read -------------------------------------------------------------------------------------------------------------

READ_SYS = """You read a brand's own creatives for a design team that will make new ones in exactly the same style. For each item you get its number, its notes, its caption start, and its pictures: the slides of a carousel in order, or the variants of a dynamic ad, or one picture.

Read what is there, exactly (from the first picture, unless a field says otherwise):
- picture_kind and purpose.
- backdrop: what the background is (flat colour, gradient, photo scene, texture, pattern) with hex for any flat colour.
- colours: every distinct colour that matters, as hex, each with its role (backdrop, panel, headline, body text, accent, product, logo).
- colour_scheme: how colours are used here.
- texts: every piece of lettering in reading order: its role (headline, kicker, body, label, price, button, caption, handwritten note, logo text), its words exactly as written, its lettering (typeset or hand-lettered, serif or sans, weight, width, case, letter spacing), its colour as hex, its size as a share of the picture's height, its place.
- layout: the skeleton a designer would copy: where the subject, each text block and the logo sit, how much of the frame each takes, alignment, margins, empty space.
- devices: recurring graphic pieces: arrows, badges, stickers, bursts, underlines, frames, icons, doodles, mascots, stars, tags, shapes behind text. Each with what it looks like.
- ad_parts: the selling parts on it, each with what it looks like and where: a row of benefit icons, a review or rating card, stars, a certification seal, a price or offer badge, a comparison, a button, a strip of product shots. Empty when there are none.
- product: how the product appears (none, hero cut-out, product shot, in hand, in use, in a scene, on a screen or interface, many products, close-up of texture), its size and place.
- imagery: the photo or illustration style: light, setting, props, people, angle, finish.
- mood: three or four words.
- slides: only for a carousel: for each slide in order, what it does (cover hook, one product, a benefit, proof, offer, call to action) and how it is laid out; then in same_across, what stays the same from slide to slide (backdrop, colours, lettering, grid, a shape that runs across slides). Empty for anything else.
Quote words in their own language. Leave a field empty when the item has none of it."""

READ_SCHEMA = obj(items=arr(obj(
    n=N,
    picture_kind=enum(*PICTURE_KINDS),
    purpose=enum(*PURPOSES),
    backdrop=S,
    colours=arr(obj(hex=S, role=S)),
    colour_scheme=enum("brand colours only", "one brand colour with neutrals", "several bright colours",
                       "colours from the photo", "black and white or one tone"),
    texts=arr(obj(role=S, words=S, lettering=S, colour=S, size=S, place=S)),
    layout=S,
    devices=arr(obj(name=S, looks=S)),
    ad_parts=arr(obj(name=S, looks=S)),
    product=S,
    imagery=S,
    mood=S,
    slides=obj(each=arr(obj(does=S, layout=S)), same_across=S),
)))


def read_pictures(d, i, it):
    many = it["files"][:3]
    kind = "slide" if is_carousel(it) else "variant"
    pics = []
    for j, f in enumerate(many):
        label = (f"Item {i + 1}. Notes: {notes_of(it)}. Caption: {it['caption'][:300]!r}" if j == 0 else f"Item {i + 1}, {kind} {j + 1}")
        pics.append((label, d / f))
    return pics


async def read(d, brand, kept):
    out = d / V / "reads.json"
    if (got := cached(out)) is not None:
        return got
    batches = chunks(kept, READ_BATCH)
    jobs = [ask(f"{brand['slug']} {V} read {k}", LUNA, READ_SYS, f"Brand: {brand['name']}. {len(batch)} items.", READ_SCHEMA,
                [p for i, it in enumerate(batch) for p in read_pictures(d, i, it)], detail="high", side=1024,
                cache=d / V / "calls" / f"read_{k}.json")
            for k, batch in enumerate(batches)]
    result = by_number(batches, await asyncio.gather(*jobs))
    json.dump(result, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return result


def short_note(it, r):
    head = next((t["words"] for t in r["texts"] if t["role"].lower().startswith("head")), "")
    devices = ", ".join(x["name"] for x in (r["devices"] + r["ad_parts"])[:5])
    where = "ad" if it["source"] != "instagram" else "post"
    return (f"{where}; {r['picture_kind']}; {r['colour_scheme']}; backdrop {r['backdrop'][:60]}; layout {r['layout'][:160]}; "
            f"devices {devices or 'none'}; headline {head[:60]!r}")


# 3. families ---------------------------------------------------------------------------------------------------------

FAMILIES_SYS = """You find the design families among a brand's own creatives (its ads and posts). A design family is one design the brand made more than once: the same layout and the same headline or message, made again for another product or flavour, in other colours, at another size or crop, with slightly changed words, or the very same creative posted twice.

Two creatives are NOT a family when only their style is alike: a different layout or a different message makes a different design, even in the same colours and lettering.

You get every creative's number, whether it is an ad or a post, and the headline read from it, and the pictures.

Answer every family of two or more creatives: its members' numbers, what varies between them, and a note of at most 12 words naming the design. A creative is in at most one family. Leave out creatives that are one of a kind."""

VARIES = ("product or flavour", "colours", "words", "size or crop", "people or scene", "nothing: the same creative")
FAMILIES_SCHEMA = obj(families=arr(obj(members=arr(N), varies=arr(enum(*VARIES)), note=S)))


def family_headline(r):
    return next((t["words"] for t in r["texts"] if t["role"].lower().startswith("head")), "") or (r["texts"][0]["words"] if r["texts"] else "")


def family_label(n, it, r):
    kind = f"ad, {it.get('days_running')} days" if it["source"] == "meta" else ("ad" if it["source"] != "instagram" else "post")
    return f"{n} ({kind}): {family_headline(r)[:70]!r}"


def grids(d, kept, out):
    font = ImageFont.truetype("arialbd.ttf", 34)
    pics, per = [], GRID_COLS * GRID_ROWS
    for g in range(0, len(kept), per):
        sheet = Image.new("RGB", (GRID_COLS * TILE_W, GRID_ROWS * TILE_H), "white")
        draw = ImageDraw.Draw(sheet)
        for k, it in enumerate(kept[g:g + per]):
            x, y = (k % GRID_COLS) * TILE_W, (k // GRID_COLS) * TILE_H
            im = Image.open(d / it["files"][0]).convert("RGB")
            im.thumbnail((TILE_W - 8, TILE_H - 8))
            sheet.paste(im, (x + 4, y + 4))
            n = str(g + k + 1)
            draw.rectangle([x + 4, y + 4, x + 18 + 22 * len(n), y + 48], fill="black")
            draw.text((x + 10, y + 7), n, fill="white", font=font)
        dest = out / f"grid_{g // per + 1}.jpg"
        sheet.save(dest, quality=90)
        pics.append(dest)
    return pics


async def families(d, brand, kept, reads):
    """The design families found on numbered grids, as lists of item ids with what varies and a note."""
    out = d / V
    out.mkdir(parents=True, exist_ok=True)
    text = f"{len(kept)} creatives:\n" + "\n".join(family_label(n + 1, it, reads[it["id"]]) for n, it in enumerate(kept))
    pics = grids(d, kept, out)
    ans = await ask(f"{brand['slug']} families grid", TERRA, FAMILIES_SYS,
                    text + f"\n\nThe pictures: {len(pics)} sheets, each tile numbered at its top left, in number order.", FAMILIES_SCHEMA,
                    pics, effort="medium", detail="high", side=2048, cache=out / "families_grid.json")
    return [{"items": [kept[n - 1]["id"] for n in f["members"] if 1 <= n <= len(kept)], "varies": f["varies"], "note": f["note"]}
            for f in ans["families"]]


# 4. group ------------------------------------------------------------------------------------------------------------

GROUP_SYS = f"""You find the visual styles a brand uses across its own creatives: its posts and its paid ads. A style is an art direction a designer would recognise across many of the brand's creatives: the same kind of picture (photo, illustration, words on colour, product still life, people photo, collage), the same way of laying things out, the same way of using colour, the same lettering and the same recurring graphic devices. Different campaigns, products, colours of the same family and topics can share one style: think of the 3 to {MAX_STYLES} looks someone would describe after scrolling the brand's feed and its ads, not of one campaign's template.

You get every item as its number, a short note of how it is made (ad or post first), and a small picture.

Rules:
- 3 to {MAX_STYLES} styles, each clearly different from the others. Never make a style of one campaign or one product: two items that differ only in product or colour are the same style.
- A style is set by how its creatives are made: the kind of picture (a clean product shot, a photo scene, people, an illustration, type only), the layout, the lettering, and the recurring pieces (doodles, hand-drawn marks, a benefit strip, a coloured band, review cards). Colour strength alone (bright or pale, warm or cool) never makes two styles: a pale and a bright creative made the same way are one style.
- When the ads look different from the posts, keep the ads' looks as their own styles: the studio makes ads.
- Cover the creatives: put every item into the style it is closest to. Use outliers only for an item that shares almost nothing with any style; outliers should be at most a tenth of the items.
- Name each style plainly by its look, never by a product or campaign.
- what_makes_it: the few features every member shares, concretely; and what varies inside the style.
- tells_apart: what tells this style apart from the style closest to it, concretely (pieces, picture kind, layout), in one sentence.
- examples: the numbers of its three clearest members, different designs.
- Order styles by how many items they hold, most first."""

GROUP_SCHEMA = obj(styles=arr(obj(name=S, what_makes_it=S, tells_apart=S, examples=arr(N), members=arr(N))), outliers=arr(N))


async def group(d, brand, designs, reads):
    kept = [x["lead"] for x in designs]
    pics = [(f"Item {i + 1}: {short_note(x['lead'], reads[x['lead']['id']])}" + (f"; {made(x)}" if made(x) else ""), d / x["lead"]["files"][0])
            for i, x in enumerate(designs)]
    return await ask(f"{brand['slug']} {V} group", TERRA, GROUP_SYS, f"Brand: {brand['name']}. {len(kept)} items.", GROUP_SCHEMA,
                     pics, effort="high", detail="low", side=384, cache=d / V / "group.json")


# 5. assign -----------------------------------------------------------------------------------------------------------

ASSIGN_SYS = """You sort a brand's creatives into its visual styles. First come the styles: each with its name, what makes it, what tells it apart from its closest style, and three example pictures of it. Then the items to sort, each with its number and picture.

For each item, give the style it belongs to by its exact name, or "none" when it fits none: compare the item with each style's example pictures and pick the style whose examples are made the same way (kind of picture, layout, lettering, recurring pieces such as doodles, bands or benefit strips), whatever its product, topic, colours or how bright they are. fit: how well it fits, 1 (barely) to 3 (clearly)."""

ASSIGN_SCHEMA = obj(items=arr(obj(n=N, style=S, fit=N)))


async def assign(d, brand, kept, styles):
    """`kept`: the designs' leads, in the order the group step numbered them (its examples are those numbers)."""
    guide = []  # each style's text, then its example pictures
    for s in styles:
        guide.append((f"Style \"{s['name']}\": {s['what_makes_it']} Tells it apart: {s['tells_apart']} Its examples follow.", None))
        guide += [(f"An example of \"{s['name']}\"", d / kept[n - 1]["files"][0]) for n in s["examples"][:3] if 1 <= n <= len(kept)]
    batches = chunks(kept, ASSIGN_BATCH)
    jobs = [ask(f"{brand['slug']} {V} assign {k}", TERRA, ASSIGN_SYS, f"Brand: {brand['name']}. {len(styles)} styles, then {len(batch)} items to sort.",
                ASSIGN_SCHEMA, guide + [(f"Item {i + 1} to sort", d / it["files"][0]) for i, it in enumerate(batch)],
                effort="low", detail="high", side=512, cache=d / V / "calls" / f"assign_{k}.json")
            for k, batch in enumerate(batches)]
    names = {s["name"].lower(): s["name"] for s in styles}
    placed = {}
    for item_id, a in by_number(batches, await asyncio.gather(*jobs)).items():
        if a["style"].lower() in names:
            placed[item_id] = (names[a["style"].lower()], a["fit"])
    return placed


# 6. cards ------------------------------------------------------------------------------------------------------------

CARD_SYS = """You write the style card of one visual style a brand uses, from the brand's own creatives in that style (pictures, with notes read from each; where a design was made in several versions, two more versions follow it). A designer or an image model that has never seen the brand must be able to make a new creative in this style that looks like the same team made it.

Write only what the pictures show. Weight everything by how many of the items show it, and give more weight to paid ads the brand has kept running for months: they are its proven creatives. One item is an example, not a rule. Be concrete and checkable: colours as hex read from the pictures; lettering by what it looks like; sizes as a share of the height; places as top, middle, bottom, left, right.

Fields:
- look: two sentences: what makes a creative of this style recognisable at a glance.
- used_for: what the brand uses this style for, from the items' purposes.
- picture_kind: the kind of picture and how it is made.
- colour_source: where a creative's colours come from: "the product" (each creative takes its colours from the product it shows), "fixed brand colours" (the same few colours on every creative), "a set the brand rotates" (each creative picks one of a few sets, whatever the product), or "the photo's scene" (a photograph's own colours).
- colour_recipe: how the colours are built from that source, concretely, as the creatives do it. You are told how strong the backdrops of all the style's creatives are, measured: the most common way follows that count, not only the shown pictures. most_common: the single way most of the items do it, one way only (never "either ... or"; the rest go to other_ways): the backdrop (flat, a wall and a lighter or deeper floor or tabletop, a gradient, a scene), how strong it is next to the source (the same colour, a mid tone, a shade deeper, a pale tint), any footer or second tone, the lettering colour on it, accents, and the shadow or light on the product; with the hex of one real item done this way, and how many of the shown items do it. other_ways: the less common ways, each with how many items.
- colour_sets: the sets items actually use, each as in one item: backdrop, second tone, headline, body text, accent (hex). At most 6, most used first.
- lettering: each text role (headline, kicker, body, label, price, button, handwritten note): looks (typeset or hand-lettered, serif or sans, weight, width, stroke ends, case, spacing), colour, size as share of height, usual length in words, and the closest free Google Fonts family.
- kinds: the kinds of creative inside this style, most used first: designs of one kind share a layout and a job (for example a headline over the product, a comparison in two columns, a review card above the product, a lineup of products with one claim, a checklist, people with the product, the product with its parts or features labelled). Each kind: a short plain name; for_what (what the brand uses it for: a product benefit, a launch, a comparison, proof, a review, an offer, a story); designs (the numbers of every shown item of this kind: every item belongs to exactly one kind); layout (where the subject, each text, the devices and the logo sit and how much of the frame each takes); pieces (what this kind carries that others don't: a benefit strip, a review card, two columns, ticks, people). A kind needs two or more designs; put one-off items into the closest kind.
- devices: recurring graphic pieces with what they look like and in how many items they appear.
- ad_parts: the selling parts its ads carry (benefit icon rows, review cards, ratings, seals, price or offer badges, buttons, comparisons): what each looks like, where it sits, in how many items. Empty when its creatives carry none.
- product: how the product appears, its size and place; "none" if the style does not show it.
- imagery: photo or illustration style: light, setting, props, people, angle, finish.
- copy: how the words of this style are written: headline length and shape (question, claim, pun, number, list), how many other texts, whether there is a call to action or a button and how often; three headlines verbatim from the items, from proven ads first.
- logo: where and how the logo appears, or that it appears only on the product, or not at all.
- carousel: when carousels of this style are shown: what the cover does, what each next slide does, and what stays the same across slides. Empty when none is shown.
- keep: the 3 to 6 things that must be there for a creative to read as this style.
- avoid: things that would break the style.
- image_description: one paragraph of at most 90 words that describes this style's look to an image model in plain words: backdrop, picture kind, layout, colours, lettering, devices, finish. No brand or product names."""

CARD_SCHEMA = obj(
    look=S, used_for=S, picture_kind=S,
    colour_source=enum("the product", "fixed brand colours", "a set the brand rotates", "the photo's scene"), colour_recipe=obj(most_common=S, items=N, other_ways=arr(obj(way=S, items=N))),
    colour_sets=arr(obj(backdrop=S, second_tone=S, headline=S, body_text=S, accent=S)),
    lettering=arr(obj(role=S, looks=S, colour=S, size=S, length=S, closest_google_font=S)),
    kinds=arr(obj(name=S, for_what=S, designs=arr(N), layout=S, pieces=S)),
    devices=arr(obj(name=S, looks=S, items=N)),
    ad_parts=arr(obj(name=S, looks=S, place=S, items=N)),
    product=S, imagery=S,
    copy=obj(headline=S, other_texts=S, call_to_action=S, examples=arr(S)),
    logo=S, carousel=S, keep=arr(S), avoid=arr(S), image_description=S,
)


def card_pictures(d, members, reads):
    """Every design of the style, numbered: the clearest, most proven 12 first in full detail with their notes (a
    repeated design with two more of its versions, the first two carousels with their next slides), then the rest small."""
    pics, extra = [], 0
    for i, x in enumerate(members):
        it = x["lead"]
        if i >= CARD_PICTURES:
            pics.append((f"Item {i + 1} ({notes_of(it)}{'; ' + made(x) if made(x) else ''})", d / it["files"][0], "low", 384))
            continue
        pics.append((f"Item {i + 1} ({notes_of(it)}{'; ' + made(x) if made(x) else ''}). Notes read from it: "
                     f"{json.dumps(reads[it['id']], ensure_ascii=False)}", d / it["files"][0]))
        pics += [(f"Item {i + 1}, the same design again ({', '.join(x['varies'])})", d / v["files"][0]) for v in x["items"][1:3]]
        if is_carousel(it) and extra < 2:
            extra += 1
            pics += [(f"Item {i + 1}, slide {j + 1}", d / f) for j, f in enumerate(it["files"][1:3], start=1)]
    return pics


async def card(d, brand, style, members, reads, k):
    leads = [x["lead"] for x in members]
    ads = sum(1 for it in leads if it["source"] != "instagram")
    measured = ", ".join(f"{n} {kind}" for kind, n in backdrop_strengths(leads, reads).items())
    text = (f"Brand: {brand['name']}. Style: {style['name']} — {style['what_makes_it']}. "
            f"{len(members)} of the brand's designs use it ({ads} paid ads, {len(members) - ads} posts; a design made several times counts once); "
            f"all are shown, the clearest and most proven first in full detail. Their backdrops, measured across all {len(members)}: {measured}.")
    return await ask(f"{brand['slug']} {V} card {k}", TERRA, CARD_SYS, text, CARD_SCHEMA, card_pictures(d, members, reads),
                     effort="medium", detail="high", side=1024, cache=d / V / "calls" / f"card_{k}.json")


# 7. core -------------------------------------------------------------------------------------------------------------

CORE_SYS = """You write the core of a brand's kit for an ad studio, from its website and the words of its own posts and ads (proven ads, kept running longest, first). It is what a copywriter and a creative director read before writing new ads for the brand. Be specific to this brand: its real product lines, its real way of talking. Nothing that would fit any brand.

Write the fields in English, but quote the brand's own words exactly as it wrote them, in their own language.
- one_line: what the brand is and sells.
- audience: who buys, as the brand speaks to them.
- positioning: how it sets itself apart.
- product_lines: names and kind (physical, software, service). No prices.
- offers_seen: offers, discounts and gifts its site or ads show, as written.
- voice: traits (3 to 5 words), how it writes (person, sentence length, humour, emoji, language mix, punctuation habits), words and phrases it uses often, what it never says, and six of its own lines verbatim that best show the voice.
- ad_voice: how its paid ads' words differ from its posts' (more direct, offers, buttons), or that they do not.
- logo: what the logo is (wordmark, symbol, both) and its colours, from the site's branding.
- brand_colours: the colours that belong to the brand everywhere (logo, site), as hex with a name."""

CORE_SCHEMA = obj(
    one_line=S, audience=S, positioning=S,
    product_lines=arr(obj(name=S, kind=enum("physical", "software", "service"))),
    offers_seen=arr(S),
    voice=obj(traits=arr(S), how_it_writes=S, uses=arr(S), never=arr(S), own_lines=arr(S)),
    ad_voice=S,
    logo=S,
    brand_colours=arr(obj(hex=S, name=S)),
)


async def core(d, brand, kept, reads):
    site = json.load(open(d / "site.json", encoding="utf-8"))
    branding = site.get("branding") or {}

    def words(it):
        r = reads.get(it["id"])
        texts = " / ".join(t["words"] for t in r["texts"]) if r else ""
        head = "ad" if it["source"] != "instagram" else "post"
        return f"- {head}: caption {it['caption'][:300]!r}" + (f" | on the picture: {texts[:300]!r}" if texts else "")

    ads = sorted((it for it in kept if it["source"] != "instagram"), key=lambda it: -weight(it))
    posts = [it for it in kept if it["source"] == "instagram"]
    text = "\n\n".join([
        f"Brand: {brand['name']}, {brand['url']}",
        "Site branding: " + json.dumps({k: branding.get(k) for k in ("colors", "fonts", "personality", "logo")}, ensure_ascii=False),
        "Site page:\n" + (site.get("markdown") or "")[:12000],
        f"Words of its paid ads, longest running first ({len(ads)}):\n" + "\n".join(words(it) for it in ads[:40]),
        f"Words of its posts ({len(posts)}):\n" + "\n".join(words(it) for it in posts[:50]),
    ])
    logo = site_logo(d, branding)
    return await ask(f"{brand['slug']} {V} core", TERRA, CORE_SYS, text + ("\n\nThe logo image from the site is attached." if logo else ""),
                     CORE_SCHEMA, [logo] if logo else [], effort="low", detail="high", cache=d / V / "core.json")


def site_logo(d, branding):
    """The site's logo as a PNG (logo.py turns SVG, data: addresses and raster files into one), fetched once; None when the site gives none."""
    dest = d / "logo.png"
    if dest.exists():
        return dest
    url = branding.get("logo") or (branding.get("images") or {}).get("logo")
    return logo_png(url, dest) if url else None


# kit -----------------------------------------------------------------------------------------------------------------

def where_used(ad_share, post_share, ads, posts):
    if not ads:
        return "posts only"
    if not posts:
        return "ads only"
    if ad_share >= 2 * post_share:
        return "mostly ads"
    if post_share >= 2 * ad_share:
        return "mostly posts"
    return "ads and posts"


async def build(slug):
    brand = BY_SLUG[slug]
    d = Path("data") / slug
    (d / V / "calls").mkdir(parents=True, exist_ok=True)
    items = json.load(open(d / "collected.json", encoding="utf-8"))["items"]
    screened = await screen(d, brand, items)
    kept = [it for it in items if screened.get(it["id"], {}).get("keep")]
    reads = await read(d, brand, kept)
    kept = [it for it in kept if it["id"] in reads]
    designs = designs_of(kept, await families(d, brand, kept, reads))
    grouped = await group(d, brand, designs, reads)
    leads = [x["lead"] for x in designs]
    placed = await assign(d, brand, leads, grouped["styles"])
    dweight = lambda x: weight(x["lead"])  # noqa: E731
    styles = []
    for st in grouped["styles"]:
        members = [x for x in designs if placed.get(x["lead"]["id"], ("",))[0] == st["name"]]
        members.sort(key=lambda x: -placed[x["lead"]["id"]][1] * dweight(x))
        if len(members) >= MIN_MEMBERS:
            styles.append((st, members))
    cards = await asyncio.gather(*[card(d, brand, st, m, reads, k) for k, (st, m) in enumerate(styles)])
    core_ans = await core(d, brand, kept, reads)

    is_ad = lambda x: x["lead"]["source"] != "instagram"  # noqa: E731

    def total(keep):
        return sum(dweight(x) for _, m in styles for x in m if keep(x)) or 1

    all_w, ad_w, post_w = total(lambda x: True), total(is_ad), total(lambda x: not is_ad(x))
    out = []
    for (st, m), c in zip(styles, cards):
        ads, posts = [x for x in m if is_ad(x)], [x for x in m if not is_ad(x)]
        a_share = round(sum(map(dweight, ads)) / ad_w, 2)
        p_share = round(sum(map(dweight, posts)) / post_w, 2)
        out.append({
            "name": st["name"], "what_makes_it": st["what_makes_it"], "tells_apart": st["tells_apart"],
            "designs": len(m), "creatives": sum(len(x["items"]) for x in m), "ads": len(ads), "posts": len(posts),
            "share": round(sum(map(dweight, m)) / all_w, 2), "ad_share": a_share, "post_share": p_share,
            "where_used": where_used(a_share, p_share, len(ads), len(posts)),
            "backdrop_strengths": backdrop_strengths([x["lead"] for x in m], reads),
            "longest_running_ad_days": max((x["lead"].get("days_running") or 0 for x in ads), default=0),
            "examples": [x["lead"]["id"] for x in m],
            "kinds": [{**{k_: v_ for k_, v_ in kd.items() if k_ != "designs"},
                       "designs": [m[n - 1]["lead"]["id"] for n in kd["designs"] if 1 <= n <= len(m)]} for kd in c["kinds"]],
            "design_versions": [{"lead": x["lead"]["id"], "items": [it["id"] for it in x["items"]], "varies": x["varies"], "note": x["note"]} for x in m],
            **{k_: v_ for k_, v_ in c.items() if k_ != "kinds"},
        })
    in_styles = {x["lead"]["id"] for _, m in styles for x in m}
    kit = {
        "version": V, "brand": brand["name"], "core": core_ans, "styles": out,
        "counts": {"collected": len(items), "kept": len(kept), "kept_ads": sum(1 for it in kept if it["source"] != "instagram"),
                   "designs": len(designs), "families": sum(1 for x in designs if len(x["items"]) > 1),
                   "designs_in_styles": len(in_styles), "outlier_designs": len(designs) - len(in_styles)},
        "outliers": [x["lead"]["id"] for x in designs if x["lead"]["id"] not in in_styles],
    }
    json.dump(kit, open(d / V / "kit.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"{slug}: kept {len(kept)}, designs {len(designs)}, in styles {len(in_styles)}, styles "
          f"{[(s['name'], s['designs'], s['ads'], s['posts'], s['where_used']) for s in out]}", flush=True)


async def safe_build(slug):
    try:
        await build(slug)
    except Exception as e:  # one brand's failure leaves the others running
        print(f"{slug}: FAILED {type(e).__name__}: {str(e)[:300]}", flush=True)


async def main(slugs):
    await asyncio.gather(*[safe_build(s) for s in slugs])
    Path("data/logs").mkdir(exist_ok=True)
    json.dump(LOG, open(f"data/logs/{V}_kit_{'_'.join(slugs)[:60]}.json", "w"), indent=1)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
