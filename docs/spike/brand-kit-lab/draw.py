"""Draws a round's four planned ads with the image model: GPT Image 2.5 (gpt-image-2.5-sunburst), medium quality, square.

The final drawing step, for implementation: the lab's draw.py for single ads (carousels are parked). An ad whose plan
shows the product is drawn with the product photo attached (the edits endpoint) and a sentence that says what it is;
any other ad is drawn from its paragraph alone. Every draft is added to data/logs/spend.json at ₹2.30, and a run stops at CAP.

usage: python final/draw.py slug [--briefs file.json]   -> data/<slug>/final/rounds/<name>/drafts/ad1..4.png
"""
import asyncio
import base64
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from brands import BRIEFS  # noqa: E402
import os  # noqa: E402

ENV = os.environ

KIT = "final"
MODEL = "gpt-image-2.5-sunburst"
PICTURES = "The attached pictures are the advertiser's own: a product, a logo. Show each of them in the ad as it is: the same product, the same logo, the same colours. Do not redraw or restyle them."
RUPEES_A_DRAFT = 2.30
CAP = 500.0
SPEND = Path("data/logs/spend.json")
SEM = asyncio.Semaphore(5)


def spent():
    return json.load(open(SPEND)) if SPEND.exists() else []


async def draw(c, dest, prompt, pics, ledger, label):
    """`pics`: the pictures to attach (none draws from the prompt alone)."""
    if dest.exists():
        return
    if sum(x["rupees"] for x in ledger) + RUPEES_A_DRAFT > CAP:
        print("  cap reached, skipped", dest, flush=True)
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    async with SEM:
        t = time.time()
        for attempt in range(2):
            if pics:
                r = await c.post("https://api.openai.com/v1/images/edits",
                                 data={"model": MODEL, "prompt": prompt + "\n\n" + PICTURES, "size": "1024x1024",
                                       "quality": "medium", "output_format": "png", "n": "1"},
                                 files=[("image[]", (p.name, p.read_bytes(), "image/png" if p.suffix == ".png" else "image/jpeg")) for p in pics])
            else:
                r = await c.post("https://api.openai.com/v1/images/generations",
                                 json={"model": MODEL, "prompt": prompt, "size": "1024x1024", "quality": "medium",
                                       "output_format": "png", "n": 1})
            if r.status_code == 200:
                break
            print("  error", dest, r.status_code, r.text[:300], flush=True)
            if attempt:
                return
        d = r.json()
        dest.write_bytes(base64.b64decode(d["data"][0]["b64_json"]))
        ledger.append({"draft": label, "rupees": RUPEES_A_DRAFT, "pictures": len(pics), "usage": d.get("usage"), "seconds": round(time.time() - t, 1)})
        json.dump(ledger, open(SPEND, "w"), indent=1)
        print(f"  drew {label} {time.time() - t:.0f}s", flush=True)


async def main(slug, name):
    SPEND.parent.mkdir(parents=True, exist_ok=True)
    ledger = spent()
    d = Path("data") / slug
    out = d / KIT / "rounds" / name
    plan = json.load(open(out / "plan.json", encoding="utf-8"))
    photo = BRIEFS[slug].get("product")
    pic = d / photo if photo and (d / photo).exists() else None
    async with httpx.AsyncClient(timeout=300, headers={"Authorization": f"Bearer {ENV['OPENAI_API_KEY']}"}) as c:
        await asyncio.gather(*[draw(c, out / "drafts" / f"ad{k + 1}.png", ad["prompt"], [pic] if pic and ad.get("shows_product") else [],
                                    ledger, f"{slug}/{KIT}/{name}/ad{k + 1}") for k, ad in enumerate(plan["ads"][:4])])
    print(f"spent so far Rs {sum(x['rupees'] for x in ledger):.2f} of Rs {CAP:.0f}")


if __name__ == "__main__":
    name = "default"
    if "--briefs" in sys.argv:  # the product photo comes from the briefs the round was planned with
        file = Path(sys.argv[sys.argv.index("--briefs") + 1])
        name = file.stem
        BRIEFS.update(json.load(open(file, encoding="utf-8")))
    asyncio.run(main(sys.argv[1], name))
