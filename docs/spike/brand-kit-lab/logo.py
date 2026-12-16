"""The brand's logo as a PNG, whatever form the site gives it in.

A site's logo address comes from the site scrape (branding.logo). It can be:
  - an SVG file (logo.svg), sometimes with a query that asks a CDN for webp,
  - an SVG written into the address itself (data:image/svg+xml;utf8,... or ;base64,...),
  - a raster file (PNG, JPEG, WebP, GIF, ICO).

logo_png() turns any of them into one PNG: the logo trimmed to its own edges, on a plain
backdrop with a margin round it. The backdrop is white, or near-black when the logo itself is
light (a white logo made for a dark header would vanish on white).

SVG is drawn with resvg (Python: resvg_py; the same renderer is @resvg/resvg-js for Node), with
system fonts off: a logo is drawn only from the bytes the site sent. Text in an SVG logo that is
not outlined into paths is then not drawn; the trimmed result would be empty, and logo_png()
returns None for it like for any logo it cannot read.

    python logo.py <address> <out.png>      draw one logo, for a check by eye
"""
import base64
import io
import sys
import urllib.parse
from pathlib import Path

from PIL import Image

LONG_SIDE = 1024        # the logo's longer side in the PNG, before the margin
MARGIN = 0.08           # margin round the logo, as a share of its longer side
LIGHT = 200             # a logo whose inked pixels average above this brightness goes on the dark backdrop
DARK_BACKDROP = (17, 17, 17)


def fetch(url):
    """The bytes and content type at a logo address: an http(s) address or a data: address."""
    if url.startswith("data:"):
        head, _, body = url.partition(",")
        kind = head[5:].split(";")[0] or "text/plain"
        data = base64.b64decode(body) if ";base64" in head else urllib.parse.unquote_to_bytes(body)
        return data, kind
    import httpx
    r = httpx.get(url, timeout=60, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    return r.content, r.headers.get("content-type", "")


def is_svg(data, kind):
    """Whether the bytes are SVG: by the content type, or by an <svg tag near the start."""
    if "svg" in kind.lower():
        return True
    start = data[:2048].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    return start.startswith(b"<svg") or (start.startswith(b"<?xml") and b"<svg" in data[:4096].lower()) or start.startswith(b"<!doctype svg")


def svg_image(data):
    """An SVG drawn at LONG_SIDE on its longer side, with transparency kept."""
    import resvg_py
    svg = data.decode("utf-8", errors="replace")
    first = Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=svg, skip_system_fonts=True))))
    wide = first.width >= first.height
    png = resvg_py.svg_to_bytes(svg_string=svg, skip_system_fonts=True,
                                **({"width": LONG_SIDE} if wide else {"height": LONG_SIDE}))
    return Image.open(io.BytesIO(bytes(png))).convert("RGBA")


def raster_image(data):
    """A raster logo, scaled so its longer side is LONG_SIDE; an icon file gives its largest size."""
    im = Image.open(io.BytesIO(data))
    if im.format == "ICO":
        im.size = max(im.ico.sizes())
    im = im.convert("RGBA")
    scale = LONG_SIDE / max(im.size)
    return im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)


def on_backdrop(im):
    """The logo trimmed to its inked pixels and laid on white, or on near-black when it is light; None when nothing is inked."""
    alpha = im.split()[3]
    box = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    if not box:
        return None
    im = im.crop(box)
    inked = [p for p in im.getdata() if p[3] > 128]
    if not inked:
        return None
    bright = sum(0.299 * r + 0.587 * g + 0.114 * b for r, g, b, _ in inked) / len(inked)
    backdrop = DARK_BACKDROP if bright > LIGHT and len(inked) > 0.02 * im.width * im.height else (255, 255, 255)
    pad = round(MARGIN * max(im.size))
    out = Image.new("RGB", (im.width + 2 * pad, im.height + 2 * pad), backdrop)
    out.paste(im, (pad, pad), mask=im.split()[3])
    return out


def logo_png(url, dest):
    """Draw the logo at url into dest as a PNG and return dest; None when the address gives no readable logo."""
    try:
        data, kind = fetch(url)
        im = svg_image(data) if is_svg(data, kind) else raster_image(data)
        out = on_backdrop(im)
    except Exception as e:  # a dead link, bytes that are neither SVG nor a picture
        print("  logo not read:", str(e)[:160], flush=True)
        return None
    if out is None:
        print("  logo not read: nothing drawn", flush=True)
        return None
    Path(dest).parent.mkdir(parents=True, exist_ok=True)
    out.save(dest)
    return Path(dest)


if __name__ == "__main__":
    print(logo_png(sys.argv[1], sys.argv[2]))
