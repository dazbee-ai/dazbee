"""The planner: one round of four paid ads for a brief, planned from the brand kit. Nothing is drawn here.

The final planner, for implementation: the lab's mixed round v8m in one file. Ads 1 and 2 come from the strict planner,
ads 3 and 4 from the free planner. There is no check step. Every call is on gpt-6.1-terra.

The strict planner (ads 1 and 2): each ad is built on one real design of the brand, its blueprint, keeping its layout
and look and making its own scene.
  S1. idea      terra, medium   brand core, menu of styles and kinds with every design, design sheets, brief, product photo
  S2. picture   terra, low      one call per ad: the blueprint (picture and reading), the style card, its colours, its texts

The free planner (ads 3 and 4), run after the strict one: each ad is composed fresh in one of the brand's styles.
  F1. idea      terra, medium   brand core, the styles, design sheets, brief, product photo, and the two strict ads
  F2. picture   terra, low      one call per ad: the full style card, three of the style's longest-run designs, its colours

Colours are not a call: code writes each ad's colours line from its style's colour source (strict_colours, free_colours).

usage: python final/plan.py slug [--briefs file.json]
  -> data/<slug>/final/rounds/<briefs file name, or "default">/plan.json  (ads 1-2 "strict", 3-4 "free")
"""
import asyncio
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ai import B, S, arr, ask, obj  # noqa: E402
from brands import BRIEFS, BY_SLUG  # noqa: E402

KIT = "final"  # data/<slug>/<KIT>/kit.json and reads.json, from final/kit.py
TERRA = "gpt-6.1-terra"

TEXTS = arr(obj(role=S, words=S))
ART_SCHEMA = obj(prompt=S)


# the strict planner's prompts --------------------------------------------------------------------------------------

STRICT_CONCEPT_SYS = """You are the creative director of a brand's in-house team. For one brief you plan two new single paid ads that look like the brand's own.

You get the brand's core (what it sells, its audience, its voice with its own lines), the brief, and a menu of the brand's visual styles. Each style says where the brand uses it and its share among the brand's paid ads and posts, and lists its kinds. A kind is one way the brand builds a creative inside that style, with what it is for, and every real design of that kind: its id, whether it was a paid ad (and how many days it ran) or a post, its purpose and its words.

Plan:
- One clear idea for the round, from the brief: who it is for, what it promises, the hook.
- Two ads that carry that idea. For each ad pick a style, a kind in that style, and one design of that kind as its blueprint, by its id exactly as listed. The new ad will be built exactly like its blueprint, with new words and the product of the brief.
  - These are paid ads: take styles in about their share among the brand's paid ads. A style the brand uses only in posts takes one ad at most, and only when it suits the brief well.
  - Pick the kind whose purpose fits what the ad says (a comparison kind for a comparison, a launch kind for a launch).
  - Prefer blueprints the brand ran as ads, and among them the ones that ran longest.
  - Two different blueprints. Make the two ads look different from each other: different kinds, or different styles, as far as each still fits the brief.
  - Never a kind built on a customer review, a testimonial or a named person's words: the brief gives none and they may never be made up.
  - Never a blueprint whose picture depends on something the brief does not have (people, a second product, a sale) unless the ad can drop it and still stand.
- For each ad write every text that will be printed on it, exactly, in the brand's voice: the same text roles as its blueprint (a headline, a note, a benefit line), each about as long as the blueprint's, none it does not have.
- Each ad says the idea in its own way: no two headlines share a key word.
- shows_product: true when the ad shows the product (a product photo is attached).
- Facts come only from the brief, the picked product and the brand core: never invent a price, a discount, a number, a date, a claim, a review or a test result.

Answer: the idea, then the two ads."""

STRICT_CONCEPT_SCHEMA = obj(
    idea=S,
    ads=arr(obj(style=S, kind=S, blueprint=S, why=S, angle=S, shows_product=B, texts=TEXTS)),
)

STRICT_RULES = """The picture is later taken apart into editable layers (texts, shapes, objects, backdrop), so every element is whole, with space around it, none running into, in front of or behind another. A photograph stays one layer.

Rules of a prompt:
- One paragraph in English, at most 170 words, plain present-tense sentences that only describe what is there. No "no", "not", "without", "never" or "avoid", except the phrase "no lettering anywhere in the scene" when the ad has a photo or a scene.
- Then the backdrop, the subject, the devices and ad parts, each with its place and size, as the blueprint has them.
- Colours: follow the given colours line exactly: name every colour of the backdrop (each part of it: wall, floor, strip), lettering, accents and shadow as hex.
- When the product photo is attached and the ad shows the product: "the product from the attached picture, unchanged, cut out from its backdrop", placed where the blueprint places its product.
- The product appears exactly once: never copies of it.
- Lettering: describe each text's lettering by its look (weight, width, case, serif or sans, hand-lettered or typeset), colour and size, never by a font name; then each text by its role with its exact words in double quotes, in reading order.
- The logo only as the style card's logo line says: on the product only means no separate logo; otherwise "the <brand> logo" with its place, size and colour; no quotes around it.
- End with four or five words for the style's finish, then "correctly spelled text"."""

STRICT_ART_SYS = f"""You write the prompt from which an image model draws one finished ad that looks like the brand's team made it, and is a new ad, not a re-run of one of theirs.

The ad is built on a blueprint: one real design of the brand, attached as a picture with its reading.

Take from the blueprint:
- the layout: how the canvas is split, where the headline, the other texts, the product and the scene sit, and how big each is;
- the kind of backdrop (a wall and floor, a flat field, a band, an overhead surface, a photograph);
- the lettering looks of each text role;
- the kinds of devices and ad parts it carries (hand-drawn rays, an underline, an arrow, a benefit strip), in the same places;
- its colour structure, as the colours line says.

Make new, from this ad's message and the product of the brief:
- the scene: what happens in the picture, the moment, the setting's objects and props, any people and what they do. Never repeat the blueprint's own props, people or action; find this ad's own, as the brand's photographer would for this message;
- the words, which are the ad's texts;
- the product, which is the product of the brief (its real photo is attached when the ad shows it). Show only what the brief names about the product. What the brief names about the product (its parts, materials, ingredients or features) belongs to it: showing it is not copying the blueprint, even when the blueprint shows its own the same way.

Keep it as simple as the blueprint: about as many objects, the same space around them. You also get the style card, the shared look of the brand's designs in this style (lettering, finish, logo, keep and avoid): follow it where the blueprint leaves something open; never add from it what the blueprint's kind of design lacks.

{STRICT_RULES}
- Start: "A finished, professional square ad for <what is advertised>."."""


# the free planner's prompts ----------------------------------------------------------------------------------------

FREE_CONCEPT_SYS = """You are the creative director of a brand's in-house team. For one brief you come up with two new single paid ads that look like the brand's own and are new ideas, not re-runs of theirs.

You get the brand's core (what it sells, its audience, its voice with its own lines), the brief, the brand's visual styles (each with its look, where the brand uses it and its share among the brand's paid ads and posts), and sheets showing every design of every style.

Come up with:
- One clear idea for the round, from the brief.
- Two ads that carry it, each in one of the brand's styles, named exactly as given, as the brand's own team would make them. Paid ads: lean on the styles the brand runs as ads. Let the four differ: in style, in what the picture shows, in how the canvas is laid out.
- For each ad, a direction: what the picture shows (the scene, the moment, the props) and how the canvas is laid out (where the headline, the product and any other text sit), in two or three sentences, new for this ad and natural for its style.
- For each ad write every text that will be printed on it, exactly, in the brand's voice and as the style's designs carry texts. Never reuse a line of the brand's own ads word for word.
- Each ad says the idea in its own way: no two headlines share a key word.
- shows_product: true when the ad shows the product (a product photo is attached).
- Never a customer review, a testimonial or a named person's words: the brief gives none and they may never be made up.
- Facts come only from the brief, the picked product and the brand core: never invent a price, a discount, a number, a date, a claim, a review or a test result.

Answer: the idea, then the two ads."""

FREE_CONCEPT_SCHEMA = obj(idea=S, ads=arr(obj(style=S, why=S, angle=S, direction=S, shows_product=B, texts=TEXTS)))

FREE_RULES = """The picture is later taken apart into editable layers (texts, shapes, objects, backdrop), so every element is whole, with space around it, none running into, in front of or behind another. A photograph stays one layer.

Rules of a prompt:
- One paragraph in English, at most 170 words, plain present-tense sentences that only describe what is there. No "no", "not", "without", "never" or "avoid", except the phrase "no lettering anywhere in the scene" when the ad has a photo or a scene.
- Then the backdrop, the subject, the devices and ad parts, each with its place and size, as the blueprint has them.
- Colours: follow the given colours line exactly: name every colour of the backdrop (each part of it: wall, floor, strip), lettering, accents and shadow as hex.
- When the product photo is attached and the ad shows the product: "the product from the attached picture, unchanged, cut out from its backdrop", placed where the blueprint places its product.
- Lettering: describe each text's lettering by its look (weight, width, case, serif or sans, hand-lettered or typeset), colour and size, never by a font name; then each text by its role with its exact words in double quotes, in reading order.
- The logo only as the style card's logo line says: on the product only means no separate logo; otherwise "the <brand> logo" with its place, size and colour; no quotes around it.
- End with four or five words for the style's finish, then "correctly spelled text"."""

FREE_ART_SYS = f"""You write the prompt from which an image model draws one finished ad that looks like the brand's team made it, and is a new ad, not a re-run of one of theirs.

You get the style card (the look of all the brand's designs in this style, read from them), three of the brand's real designs in this style as pictures, this ad's direction and texts, and its colours.

Follow the direction for the scene and the layout. Keep fixed what makes the style the brand's:
- the colours as the colours line says;
- the lettering of each text role as the style card gives it;
- only the kinds of devices and ad parts the style card lists, used as the brand uses them;
- the picture kind, imagery and finish of the style;
- the logo as the style card's logo line says;
- the space and simplicity of the brand's own designs.
Show only the product of the brief and what the brief names about it; no props, people or action copied from the designs shown.

{FREE_RULES}
- Start: "A finished, professional square ad for <what is advertised>."."""


# the kit, as the planners read it ----------------------------------------------------------------------------------

def headline(read):
    texts = read.get("texts") or []
    h = next((t["words"] for t in texts if t["role"].lower().startswith("head")), texts[0]["words"] if texts else "")
    return " ".join(h.split())


def labels(kit):
    """D1, D2, … for every design, in menu order."""
    order = [i for s in kit["styles"] for kd in s["kinds"] for i in kd["designs"]]
    return {i: f"D{n + 1}" for n, i in enumerate(order)}


def sheets(d, kit, items, label, out, tile=150):
    """One sheet per style: a row per kind, each design a small tile with its label. Saved in `out`."""
    font = ImageFont.load_default(size=16)
    pics = []
    for k, s in enumerate(kit["styles"]):
        cols = max(len(kd["designs"]) for kd in s["kinds"])
        sheet = Image.new("RGB", (cols * (tile + 8) + 8, len(s["kinds"]) * (tile + 52) + 8), "white")
        draw = ImageDraw.Draw(sheet)
        for r, kd in enumerate(s["kinds"]):
            y = r * (tile + 52) + 8
            draw.text((8, y), f"{s['name']} / {kd['name']}", fill="black", font=font)
            for c, i in enumerate(kd["designs"]):
                im = Image.open(d / items[i]["files"][0]).convert("RGB")
                im.thumbnail((tile, tile))
                x = 8 + c * (tile + 8)
                sheet.paste(im, (x, y + 22))
                draw.rectangle([x, y + 22, x + 44, y + 42], fill="black")
                draw.text((x + 4, y + 23), label[i], fill="white", font=font)
        path = out / f"menu_sheet_{k}.jpg"
        path.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(path, quality=70)
        pics.append((f"Sheet of the style \"{s['name']}\": each row is one kind, each tile one design with its label.", path, "high", 1536))
    return pics


def menu(kit, reads, items, label):
    """The strict planner's menu: every style, its kinds, and every design of each kind."""
    rows = []
    for s in kit["styles"]:
        kinds = []
        for kd in s["kinds"]:
            designs = []
            for i in kd["designs"]:
                it, r = items[i], reads[i]
                ran = f"paid ad, ran {it.get('days_running', 0)} days" if it["source"] != "instagram" else "post"
                designs.append(f"{label[i] + ' = ' if label else ''}{i} · {ran} · {r.get('purpose', '')} · \"{headline(r)}\"")
            kinds.append({"kind": kd["name"], "for": kd["for_what"], "layout": kd["layout"], "designs": designs})
        rows.append({"style": s["name"], "where_used": s["where_used"], "share_of_its_paid_ads": f"{round(s['ad_share'] * 100)}%",
                     "share_of_its_posts": f"{round(s['post_share'] * 100)}%", "looks": s["look"], "kinds": kinds})
    return json.dumps(rows, ensure_ascii=False, indent=1)


def styles_text(kit):
    """The free planner's list of styles."""
    return json.dumps([{"style": s["name"], "looks": s["look"], "used_for": s["used_for"], "where_used": s["where_used"],
                        "share_of_its_paid_ads": f"{round(s['ad_share'] * 100)}%", "share_of_its_posts": f"{round(s['post_share'] * 100)}%",
                        "copy": s["copy"]} for s in kit["styles"]], ensure_ascii=False, indent=1)


def strict_card(style):
    """The style card a blueprint ad gets: the shared look."""
    keep = ("name", "look", "picture_kind", "colour_source", "lettering", "imagery", "logo", "keep", "avoid")
    return json.dumps({k: style[k] for k in keep if k in style}, ensure_ascii=False, indent=1)


def free_card(style):
    """The whole style card, without the bookkeeping."""
    keep = ("name", "look", "used_for", "picture_kind", "colour_source", "colour_recipe", "colour_sets", "lettering", "devices",
            "ad_parts", "product", "imagery", "copy", "logo", "keep", "avoid")
    return json.dumps({k: style[k] for k in keep if k in style}, ensure_ascii=False, indent=1)


def strict_colours(style, read, product_shown):
    """A blueprint ad's colours, by the style's colour source. From the product: the blueprint's colour structure with the
    colour taken from this product. A rotating set: any of the style's sets. A photo: the new scene's own colours, in the
    blueprint's light and palette."""
    theirs = json.dumps(read.get("colours", []), ensure_ascii=False)
    source = style["colour_source"]
    if source == "the product" and product_shown:
        return ("Colours: from the product, as the brand does in this style. The blueprint's colours were taken from its own "
                f"product: {theirs}. Keep that structure: every part that took its colour from the blueprint's product takes this product's main "
                "colour, read from the attached photo; every part that was a darker or lighter shade of it takes the same shade of "
                "the product's colour; white or cream lettering stays as it was. "
                f"The style's recipe, for reference: {style['colour_recipe']['most_common']}")
    if source == "a set the brand rotates":
        sets = json.dumps(style.get("colour_sets", []), ensure_ascii=False)
        return (f"Colours: one of the style's own colour sets, the one that suits this ad and its product best: {sets}. "
                f"Use it the way the blueprint uses its colours: {theirs}.")
    if source == "the photo's scene":
        return (f"Colours: the new scene's own colours, in the blueprint's light and palette ({theirs}); the lettering and devices "
                "keep the blueprint's colours.")
    return f"Colours: the brand's fixed colours as the blueprint uses them: {theirs}."


def free_colours(style, product_shown):
    """A fresh ad's colours, from the style's colour source, its recipe and its sets."""
    source, recipe = style["colour_source"], style["colour_recipe"]["most_common"]
    if source == "the product" and product_shown:
        return ("Colours: from the product, as the brand does in this style: read the product's main colour from the attached photo and "
                f"build the ad's colours from it by the style's recipe: {recipe}")
    sets = json.dumps(style.get("colour_sets", []), ensure_ascii=False)
    if source == "a set the brand rotates":
        return f"Colours: one of the style's own colour sets, the one that suits this ad best: {sets}, used by the style's recipe: {recipe}"
    if source == "the photo's scene":
        return f"Colours: the scene's own colours, in the style's light and palette: {recipe}; lettering and devices as the style's sets: {sets}"
    return f"Colours: the brand's fixed colours, by the style's recipe: {recipe}; its sets: {sets}"


def blueprint_read(read):
    return json.dumps({k: read[k] for k in ("picture_kind", "backdrop", "layout", "texts", "devices", "ad_parts", "product", "imagery", "mood")
                       if k in read}, ensure_ascii=False, indent=1)


def texts_of(texts):
    return "\n".join(f"- {t['role']}: \"{t['words']}\"" for t in texts)


def find(seq, name, key="name"):
    return next((x for x in seq if x[key].lower() == name.lower()), seq[0])


def longest_run(ids, items, n=3):
    """The ads that ran longest first, then posts."""
    def w(i):
        it = items[i]
        return (it["source"] != "instagram", it.get("days_running", 0))
    return sorted(ids, key=w, reverse=True)[:n]


def already(strict_plan):
    """What the free planner is told about the round's two strict ads, so that its own two differ from them."""
    ads = "\n".join(f"- {a['style']} / {a['kind']}: \"{a['texts'][0]['words'] if a['texts'] else ''}\", {a['angle']}" for a in strict_plan["ads"])
    return ("\n\nThis round already has two ads, built on the brand's own designs, for this idea: "
            f"{strict_plan['idea']}\n{ads}\nUse the same idea. Make your two ads differ from these two: in style, or in what the picture shows "
            "and how the canvas is laid out; no headline of yours shares a key word with theirs.")


# the round ---------------------------------------------------------------------------------------------------------

class Round:
    """What both planners read: the brand, its kit, the brief and the product photo."""

    def __init__(self, slug, brief, out):
        self.slug, self.brief, self.out = slug, brief, out
        self.d = d = Path("data") / slug
        self.brand = BY_SLUG[slug]
        self.kit = json.load(open(d / KIT / "kit.json", encoding="utf-8"))
        self.reads = json.load(open(d / KIT / "reads.json", encoding="utf-8"))
        self.items = {it["id"]: it for it in json.load(open(d / "collected.json", encoding="utf-8"))["items"]}
        self.product = bool(brief.get("product")) and (d / brief["product"]).exists()
        self.photo = [("The product's real photo.", d / brief["product"])] if self.product else []
        self.facts = "\n".join(f"- {x}" for x in brief.get("product_facts", []))
        self.label = labels(self.kit)
        self.sheets = sheets(d, self.kit, self.items, self.label, out / "sheets")

    def tail(self):
        """The end of each idea step's text: the picked product, whether a photo is attached, the brief."""
        parts = ["Picked product:\n" + self.facts] if self.facts else []
        parts.append("A product photo is attached." if self.product else "No product photo is attached.")
        parts.append(f"The brief:\n{self.brief['words']}")
        return parts

    def advertised(self):
        return f"What is advertised: {self.brief['words']}" + (f"\nProduct facts:\n{self.facts}" if self.facts else "")

    def shown(self, ad):
        return "The product's real photo is attached and this ad shows it." if ad else "This ad does not show the product."


async def strict_ads(r):
    """Ads 1 and 2, each built on one real design of the brand."""
    calls = r.out / "strict" / "calls"
    parts = [f"Brand core:\n{json.dumps(r.kit['core'], ensure_ascii=False, indent=1)}",
             f"The brand's styles and kinds:\n{menu(r.kit, r.reads, r.items, r.label)}",
             "Every design is also shown on the attached sheets, small, by its label (D1, D2, …): look at them to see how each "
             "kind and design looks while you pick. Give each blueprint by its id, not its label."] + r.tail()
    concept = await ask(f"{r.slug} strict idea", TERRA, STRICT_CONCEPT_SYS, "\n\n".join(parts), STRICT_CONCEPT_SCHEMA,
                        r.photo + r.sheets, effort="medium", detail="high", cache=calls / "plan_concept.json")

    style_of = {i: s for s in r.kit["styles"] for kd in s["kinds"] for i in kd["designs"]}
    kind_of = {i: kd for s in r.kit["styles"] for kd in s["kinds"] for i in kd["designs"]}

    async def art(k, ad):
        bp = ad["blueprint"] if ad["blueprint"] in style_of else next(iter(style_of))
        style, read = style_of[bp], r.reads[bp]
        shows = ad["shows_product"] and r.product
        colours = strict_colours(style, read, shows)
        text = "\n\n".join([
            f"The blueprint's reading:\n{blueprint_read(read)}",
            f"Style card:\n{strict_card(style)}",
            colours,
            f"The brand: {r.brand['name']}.",
            "The canvas: square, 1024 × 1024 px.",
            r.advertised(),
            "The ad's texts, in reading order:\n" + texts_of(ad["texts"]),
            r.shown(shows),
        ])
        pics = [("The blueprint: the brand's own design to rebuild.", r.d / r.items[bp]["files"][0])] + (r.photo if shows else [])
        a = await ask(f"{r.slug} strict picture {k}", TERRA, STRICT_ART_SYS, text, ART_SCHEMA, pics, effort="low", detail="high",
                      cache=calls / f"plan_art_{k}.json")
        return {"planner": "strict", "style": style["name"], "kind": kind_of[bp]["name"], "blueprint": bp, "why": ad["why"],
                "angle": ad["angle"], "colours": colours, "shows_product": shows, "texts": ad["texts"], "prompt": a["prompt"]}

    ads = await asyncio.gather(*[art(k, ad) for k, ad in enumerate(concept["ads"][:2])])
    return {"idea": concept["idea"], "ads": ads}


async def free_ads(r, strict_plan):
    """Ads 3 and 4, each composed fresh in one of the brand's styles, different from the two strict ads."""
    calls = r.out / "free" / "calls"
    parts = [f"Brand core:\n{json.dumps(r.kit['core'], ensure_ascii=False, indent=1)}", f"The brand's styles:\n{styles_text(r.kit)}",
             "Every design of every style is shown on the attached sheets, one sheet per style."] + r.tail()
    concept = await ask(f"{r.slug} free idea", TERRA, FREE_CONCEPT_SYS + already(strict_plan), "\n\n".join(parts), FREE_CONCEPT_SCHEMA,
                        r.photo + r.sheets, effort="medium", detail="high", cache=calls / "plan_concept.json")

    async def art(k, ad):
        style = find(r.kit["styles"], ad["style"])
        shows = ad["shows_product"] and r.product
        colours = free_colours(style, shows)
        shown = longest_run([x["lead"] for x in style["design_versions"]], r.items)
        text = "\n\n".join([
            f"Style card:\n{free_card(style)}",
            colours,
            f"The brand: {r.brand['name']}.",
            "The canvas: square, 1024 × 1024 px.",
            r.advertised(),
            f"This ad's direction: {ad['direction']}",
            "The ad's texts, in reading order:\n" + texts_of(ad["texts"]),
            r.shown(shows),
        ])
        pics = [("A real design in this style.", r.d / r.items[i]["files"][0], "high", 512) for i in shown] + (r.photo if shows else [])
        a = await ask(f"{r.slug} free picture {k}", TERRA, FREE_ART_SYS, text, ART_SCHEMA, pics, effort="low", detail="high",
                      cache=calls / f"plan_art_{k}.json")
        return {"planner": "free", "style": style["name"], "kind": "free", "blueprint": shown[0], "shown": shown, "why": ad["why"],
                "angle": ad["angle"], "direction": ad["direction"], "colours": colours, "shows_product": shows, "texts": ad["texts"],
                "prompt": a["prompt"]}

    return await asyncio.gather(*[art(k, ad) for k, ad in enumerate(concept["ads"][:2])])


async def plan(slug, brief, name="default"):
    out = Path("data") / slug / KIT / "rounds" / name
    r = Round(slug, brief, out)
    first = await strict_ads(r)
    second = await free_ads(r, first)
    result = {"idea": first["idea"], "ads": first["ads"] + second}
    json.dump(result, open(out / "plan.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(slug, [(a["planner"], a["style"]) for a in result["ads"]], flush=True)
    return result


if __name__ == "__main__":
    name = "default"
    if "--briefs" in sys.argv:  # another set of briefs: its own folder, the brands' briefs replaced
        file = Path(sys.argv[sys.argv.index("--briefs") + 1])
        name = file.stem
        BRIEFS.update(json.load(open(file, encoding="utf-8")))
    asyncio.run(plan(sys.argv[1], BRIEFS[sys.argv[1]], name))
