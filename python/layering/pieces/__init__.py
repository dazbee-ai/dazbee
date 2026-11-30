"""Split pieces: a picture's split layers cut into one split piece per planned part.

The split model (Ming-Image Design-Layer on ComfyUI, run unguided unless a call asks for guidance) gives a few
layers at a working size of about 512 or 1024 px: all the text, all the shapes and logos, a cut-out or two, the
backdrop. A person wants each headline, button, logo and product as a layer of its own, looking as it does in the
picture. `make_pieces` gets there by the boxes Dazbee's layer plan gives its parts, in six steps, each a module
of its own, on pictures in memory and on the CPU:

1. cleanup: stray copies, copies of what is behind and wrong shadows leave the split layers;
2. cutout: each layer is cut into one piece per planned part, each with its turned box;
3. check: the cut-outs the split model left in the backdrop are found;
4. ad_pixels: each piece is drawn at the picture's own size, with the picture's pixels wherever it shows the piece;
5. edges: the edges of flat-coloured pieces are read from the picture itself;
6. soft: a piece's soft pixels take the alpha and the colour with which the pieces show the picture.
"""

import base64
import io
import time

import cv2
import numpy as np
from PIL import Image

from .ad_pixels import keep_ad_pixels
from .bg_clean import BackgroundCleanFn, apply_background_clean
from .check import stuck_cutouts
from .cleanup import EMPTY_LAYER, SegmentObjectFn, clean_layers, over
from .cutout import cut_layers
from .edges import read_edges
from .soft import solve_soft

# Alpha of 255 from which a pixel is part of what a piece shows: a piece is cropped to these.
SEEN = 8
# A speck: a group of at most SPECK_PIXELS joined pixels, all below SPECK_ALPHA of 255. It is cleared, so one faint
# stray pixel doesn't stretch a piece's place.
SPECK_PIXELS = 4
SPECK_ALPHA = 64
# The difference of 255 above which a pixel of the stacked pieces is off from the picture.
OFF = 8
# The plan's grid: a box's corners are whole numbers from 0 to GRID - 1, laid over the whole picture.
GRID = 1000


def make_pieces(
    picture: Image.Image,
    parts: list[dict],
    layers: list[np.ndarray],
    *,
    segment_object: SegmentObjectFn | None = None,
    clean_background: BackgroundCleanFn | None = None,
) -> dict | None:
    """The split pieces of `picture`, as the contract's `pieces` holds them. None when a part is planned in a layer
    the split didn't give, or when no piece shows anything.

    picture: the picture at its own size. parts: the planned parts, each {"id", "kind", "shadow", "layer" (1 is the
    top one), "box": {"left", "top", "right", "bottom"} on the plan's grid}. layers: the split layers, top first,
    as float RGBA arrays (0 to 1) at the working size. segment_object: optional semantic object segmenter callback
    (e.g. MultiMatte) used to de-bake leaked opaque backdrop slabs on cut-outs. clean_background: optional backdrop
    cleaner callback (e.g. pre-merged BF16 FLUX.1-Fill-dev) run with auto-adaptive tight silhouettes.
    """
    if max(part["layer"] for part in parts) > len(layers):
        return None
    started = time.monotonic()
    width, height = picture.size
    working = (layers[0].shape[1], layers[0].shape[0])
    picture = picture.convert("RGB")
    target = np.asarray(picture).astype(np.float32) / 255
    planned = [_in_pixels(part, width, height) for part in parts]

    cleaned = clean_layers(picture, planned, [layer.copy() for layer in layers], segment_object=segment_object)
    # The cutout and the check read the layers as they would be saved: rounded to 8 bits.
    cleaned = [(np.clip(layer, 0, 1) * 255 + 0.5).astype(np.uint8).astype(np.float32) / 255 for layer in cleaned]
    cut = cut_layers(planned, cleaned, picture.size)
    stuck = stuck_cutouts(planned, cleaned, picture.size)
    sharp = keep_ad_pixels(picture, cut, working)
    edged = read_edges(target, sharp, max(width, height) / max(working))
    solved = solve_soft(target, edged, protect_cutout_shadows=True)

    cropped_pieces = []
    for piece in solved:
        cropped = _shown(piece["place"], piece["pixels"], piece["kind"] != "other")
        if cropped is None:
            continue
        (x, y), pixels = cropped
        cropped_pieces.append(
            {
                "pixels": pixels,
                "x": x,
                "y": y,
                "width": pixels.shape[1],
                "height": pixels.shape[0],
                "part": piece["part"],
                "kind": piece["kind"],
                "layer": piece["layer"],
                "turned": piece["turned"],
            }
        )
    if not cropped_pieces:
        return None

    if clean_background is not None:
        back = len(layers)
        while back > 1 and (layers[back - 1][..., 3] > 0.5).mean() < EMPTY_LAYER:
            back -= 1
        ming_bg_u8 = np.clip(over(layers[back - 1 :]) * 255.0 + 0.5, 0, 255).astype(np.uint8)
        apply_background_clean(
            picture,
            cropped_pieces,
            Image.fromarray(ming_bg_u8, mode="RGB"),
            clean_background,
            working,
        )

    items, shown = [], []
    for piece in cropped_pieces:
        pixels = piece["pixels"]
        shown.append(pixels)
        items.append(
            {
                "png": _png(pixels),
                "x": piece["x"],
                "y": piece["y"],
                "width": piece["width"],
                "height": piece["height"],
                "part": piece["part"],
                "kind": piece["kind"],
                "layer": piece["layer"],
                "turned": piece["turned"],
            }
        )
    return {
        "width": width,
        "height": height,
        "items": items,
        "stuck": stuck,
        "closeness": _closeness(items, shown, target),
        "seconds": round(time.monotonic() - started, 3),
    }


def _in_pixels(part: dict, width: int, height: int) -> dict:
    """A planned part as the steps read it: its id, kind, shadow and layer, and its box as (left, top, right,
    bottom) in the picture's pixels, right and bottom just past it. A grid cell is 1/GRID of the picture each way."""
    box = part["box"]
    left, top = int(box["left"] * width / GRID), int(box["top"] * height / GRID)
    right = max(left + 1, int(np.ceil((box["right"] + 1) * width / GRID)))
    bottom = max(top + 1, int(np.ceil((box["bottom"] + 1) * height / GRID)))
    return {
        "id": part["id"],
        "kind": part["kind"],
        "shadow": part["shadow"],
        "layer": part["layer"],
        "box": (left, top, right, bottom),
    }


def _shown(place: list[int], pixels: np.ndarray, planned: bool) -> tuple[tuple[int, int], np.ndarray] | None:
    """A piece cropped to the pixels it shows, its specks cleared first: its new top-left corner and its pixels,
    or None when it shows nothing. A piece that is nothing but specks keeps them when it is a planned part's, and
    shows nothing when it is a piece of no part.

    place: the piece's [x, y, width, height] in the picture's pixels. pixels: the place's pixels as RGBA bytes.
    planned: whether the piece is a planned part's.
    """
    seen = pixels[..., 3] >= SEEN
    if not seen.any():
        return None
    count, groups = cv2.connectedComponents(seen.astype(np.uint8), connectivity=8)
    if count > 2 or not planned:
        flat = groups.ravel()
        sizes = np.bincount(flat, minlength=count)
        strongest = np.zeros(count, dtype=np.uint8)
        np.maximum.at(strongest, flat, pixels[..., 3].ravel())
        drop_lut = (sizes <= SPECK_PIXELS) & (strongest < SPECK_ALPHA)
        drop_lut[0] = False
        if drop_lut.any():
            specks = drop_lut[groups]
            if not (planned and specks[seen].all()):
                pixels = pixels.copy()
                pixels[specks, 3] = 0
                seen &= ~specks
    rows, cols = np.nonzero(seen.any(axis=1))[0], np.nonzero(seen.any(axis=0))[0]
    if len(rows) == 0:
        return None
    return (place[0] + int(cols[0]), place[1] + int(rows[0])), pixels[rows[0] : rows[-1] + 1, cols[0] : cols[-1] + 1]


def _closeness(items: list[dict], shown: list[np.ndarray], target: np.ndarray) -> dict:
    """How far the pieces, drawn over each other back to front, are from the picture: the mean difference of 255,
    and the percent of pixels off by more than OFF.

    items: the pieces as they are returned, front to back. shown: the pixels of each, as RGBA bytes. target: the
    picture as float RGB (0 to 1).
    """
    stacked = np.zeros_like(target)
    for item, pixels in zip(reversed(items), reversed(shown), strict=True):
        x, y, w, h = item["x"], item["y"], item["width"], item["height"]
        rgba = pixels.astype(np.float32) / 255
        alpha = rgba[..., 3:4]
        stacked[y : y + h, x : x + w] = rgba[..., :3] * alpha + stacked[y : y + h, x : x + w] * (1 - alpha)
    off = np.abs(stacked - target).max(axis=2) * 255
    return {"mean": round(float(off.mean()), 3), "off": round(float((off > OFF).mean()) * 100, 2)}


def _png(pixels: np.ndarray) -> str:
    """RGBA bytes as a PNG, base64; packed lightly, as the time is billed and the bytes are stored again."""
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG", compress_level=1)
    return base64.b64encode(buffer.getvalue()).decode()
