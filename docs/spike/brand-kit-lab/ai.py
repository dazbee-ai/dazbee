"""The one helper every model call of the final pipeline goes through (a copy of the lab's llm.py).

Text calls with pictures, JSON answers and a cache, on the OpenAI Responses API; every call's cost is added
to data/logs/api_spend.json.

ask(...) with `cache=<path>` returns the saved answer when the file exists, so a rerun only makes missing calls.
Every call is logged to LOG (seconds, tokens, and on the API its cost) for the run's notes.
"""
import asyncio
import base64
import io
import json
import os
import sys
import time
from pathlib import Path

from PIL import Image  # noqa: E402

LOG = []
SEM = asyncio.Semaphore(6)
# USD per million tokens (input, cached input, output), from the app's ai_prices table, and its 18% fee on OpenAI.
PRICES = {"gpt-6-luna": (0.10, 0.01, 0.50), "gpt-6.1-terra": (1.00, 0.05, 5.00)}
FEE = 0.18
RUPEES_A_DOLLAR = 88.0  # an assumed rate for the running total
API_SPEND = Path("data/logs/api_spend.json")


def cost_usd(model, usage):
    pin, pcached, pout = PRICES[model]
    cached = (usage.get("input_tokens_details") or {}).get("cached_tokens") or 0
    fresh = (usage.get("input_tokens") or 0) - cached
    return (fresh * pin + cached * pcached + (usage.get("output_tokens") or 0) * pout) / 1e6 * (1 + FEE)


async def via_api(sent):
    import httpx
    ENV = os.environ
    async with httpx.AsyncClient(timeout=400) as c:
        r = await c.post("https://api.openai.com/v1/responses", json={**sent, "store": False},
                         headers={"Authorization": f"Bearer {ENV['OPENAI_API_KEY']}"})
    if r.status_code != 200:
        raise RuntimeError(f"API {r.status_code}: {r.text[:300]}")
    return r.json()


def record_spend(label, model, usage):
    usd = cost_usd(model, usage)
    API_SPEND.parent.mkdir(parents=True, exist_ok=True)
    lock = API_SPEND.with_suffix(".lock")
    while True:  # one process at a time reads and rewrites the ledger
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL)
            break
        except FileExistsError:
            time.sleep(0.05)
    try:
        ledger = json.load(open(API_SPEND)) if API_SPEND.exists() else []
        ledger.append({"call": label, "model": model, "usd": round(usd, 5), "usage": usage, "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
        json.dump(ledger, open(API_SPEND, "w"), indent=1)
    finally:
        os.close(fd)
        os.remove(lock)
    return usd


def api_total_rupees():
    ledger = json.load(open(API_SPEND)) if API_SPEND.exists() else []
    return sum(x["usd"] for x in ledger) * RUPEES_A_DOLLAR


def img_url(path, side=768):
    im = Image.open(path).convert("RGB")
    im.thumbnail((side, side))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def strict(schema):
    if isinstance(schema, dict):
        if schema.get("type") == "object":
            schema.setdefault("additionalProperties", False)
            schema["required"] = list(schema.get("properties", {}).keys())
        for v in schema.values():
            strict(v)
    elif isinstance(schema, list):
        for v in schema:
            strict(v)
    return schema


async def ask(label, model, instructions, text, schema, images=(), effort="low", detail="low", side=768, cache=None):
    """`images` is a list of paths, or of (caption, path) pairs to label each picture in the message; a pair whose path
    is None adds its caption alone; (caption, path, detail, side) sets that picture's own detail and size."""
    if cache and Path(cache).exists():
        return json.load(open(cache, encoding="utf-8"))
    content = [{"type": "input_text", "text": text}]
    for img in images:
        pic_detail, pic_side = detail, side
        if isinstance(img, tuple):
            content.append({"type": "input_text", "text": img[0]})
            if len(img) == 4:
                pic_detail, pic_side = img[2], img[3]
            img = img[1]
        if img is None:
            continue
        content.append({"type": "input_image", "image_url": img_url(img, pic_side), "detail": pic_detail})
    sent = {
        "model": model,
        "input": [{"role": "system", "content": instructions}, {"role": "user", "content": content}],
        "text": {"format": {"type": "json_schema", "name": "answer", "schema": strict(json.loads(json.dumps(schema))), "strict": True}},
        "reasoning": {"effort": effort},
    }
    async with SEM:
        t = time.time()
        for attempt in range(4):
            try:
                resp = await asyncio.wait_for(via_api(sent), timeout=420)
                out = "".join(
                    p.get("text", "")
                    for it in resp.get("output", [])
                    if it.get("type") == "message"
                    for p in it.get("content", [])
                )
                answer = json.loads(out)
                break
            except Exception as e:  # plan errors, cut answers
                print(f"  retry {label}: {str(e)[:160]}", flush=True)
                if attempt == 3:
                    raise
                await asyncio.sleep(10 * (attempt + 1))
    u = resp.get("usage") or {}
    rupees = record_spend(label, model, u) * RUPEES_A_DOLLAR
    LOG.append({"label": label, "model": model, "seconds": round(time.time() - t, 1), "in": u.get("input_tokens"), "out": u.get("output_tokens"),
                "rupees": round(rupees, 2)})
    print(f"  {label}: {time.time() - t:.0f}s in {u.get('input_tokens')} out {u.get('output_tokens')}"
          + f" Rs {rupees:.2f}", flush=True)
    if cache:
        Path(cache).parent.mkdir(parents=True, exist_ok=True)
        json.dump(answer, open(cache, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return answer


S = {"type": "string"}
N = {"type": "integer"}
B = {"type": "boolean"}


def arr(items):
    return {"type": "array", "items": items}


def obj(**props):
    return {"type": "object", "properties": props}


def enum(*values):
    return {"type": "string", "enum": list(values)}
