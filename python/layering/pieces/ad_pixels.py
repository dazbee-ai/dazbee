"""The picture's own pixels: each split piece at the picture's own size, with the picture's pixels wherever the
picture shows the piece.

The split model draws every layer at the working size, where small lettering doesn't hold: words printed on a
product come back misshapen, and every piece is a little soft once it is stretched to the picture's size.

- Effective occlusion includes BOTH front layers (dilated to catch text anti-aliasing fringes) AND z-order-swapped
  behind foreground pieces (where another foreground piece behind this one overlaps it and explains the picture
  significantly better than this piece does — preventing adjacent/overlapping props from bleeding onto bezels).
- Cut-out pieces use shadow-safe restoration:
  * Solid unoccluded interiors (`alpha >= 0.96`): exact full-res picture pixels (crisp packaging text & product detail).
  * Anti-aliased rims and soft shadows (`alpha < 0.96`): smooth split-model alpha & RGB directly (zero jagged grain
    transfer and zero white-cloud bleed into drop shadows).
  * Occluded / z-order-swapped regions: colour-harmonized split-model inpaint.
- Flat-coloured pieces (text, shape, graphic, logo) and the backdrop keep full-res solid interiors + harmonized
  occluded regions so `edges.py` can read crisp thin strokes afterward.
"""

import math
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from PIL import Image

# The piece's alpha from which a pixel is the piece's own colour in the picture.
SOLID = 0.98
# The alpha of everything in front up to which a pixel shows in the picture.
FREE = 0.02
# The split model's pixels are kept within this many pixels, at the picture's size, of the piece's own soft edge.
EDGE_PX = 1
# And within this many of a piece in front.
COVER_PX = 4
# From there the picture's pixels fade in over this many pixels.
BLEND_PX = 3
# The reaches, in pixels, the colour difference is measured over: it comes from the shortest one with enough of the
# picture around.
MATCH_REACHES = (6, 24, 96)
# Enough is this share of the reach's window showing the picture.
MATCH_ENOUGH = 0.15
# The colour difference is worked out at one in this many of the size.
MATCH_SCALE = 4
# The room around a window there, so the blurs fade out as they would on the whole picture.
MATCH_PAD = 3 * MATCH_REACHES[-1] // MATCH_SCALE
# The pixels around a piece that its weights can depend on.
WINDOW_PAD = COVER_PX + BLEND_PX + 2
# Z-order-swap behind-occlusion error advantage threshold (0 to 1).
SWAP_ERR_MARGIN = 0.08
# The threads the pieces of one split layer are worked on at once.
WORKERS = 8


def keep_ad_pixels(picture: Image.Image, pieces: list[dict], working: tuple[int, int]) -> list[dict]:
    """The pieces at the picture's own size, in the same order.

    picture: the picture at its own size. pieces: front to back, each with "layer", "place": [x, y, width,
    height] at the working size, "turned": its turned box there or None, and "pixels": the place's pixels as RGBA
    bytes. working: the working (width, height).

    Each piece comes back with its "place" and "turned" in the picture's pixels, its "pixels" there, and "model":
    the split model's own pixels of the same place, stretched and nothing more.
    """
    width, height = picture.size
    target = np.asarray(picture.convert("RGB")).astype(np.float32) / 255
    windows = [_windows(piece["place"], working, picture.size) for piece in pieces]
    with ThreadPoolExecutor(WORKERS) as pool:
        stretched = list(pool.map(_stretch, pieces, windows))

    # How much of each pixel the layers in front let through.
    clear = np.ones((height, width), np.float32)
    results = [None] * len(pieces)
    kx, ky = width / working[0], height / working[1]
    for layer in sorted({piece["layer"] for piece in pieces}):
        here = [index for index, piece in enumerate(pieces) if piece["layer"] == layer]
        with ThreadPoolExecutor(WORKERS) as pool:
            done = pool.map(
                lambda index: _restore(index, pieces, stretched, windows, target, clear),
                here,
            )
            for index, result in zip(here, done, strict=True):
                results[index] = result
        for index in here:
            x0, y0, x1, y1 = windows[index][1]
            clear[y0:y1, x0:x1] *= 1 - stretched[index][..., 3]
            results[index] = {
                **pieces[index],
                **results[index],
                "turned": _stretched_box(pieces[index]["turned"], kx, ky),
            }
    return results


def _windows(place: list[int], working: tuple[int, int], size: tuple[int, int]) -> tuple[tuple, tuple]:
    """A piece's window at the working size and the same window at the picture's size, each (left, top, right,
    bottom), with room around the piece for its weights. Their sides lie where the two pixel grids meet."""
    x, y, w, h = place
    sides = []
    for start, length, small, large in ((x, w, working[0], size[0]), (y, h, working[1], size[1])):
        q, p = small // math.gcd(small, large), large // math.gcd(small, large)
        pad = math.ceil(WINDOW_PAD * q / p) + 2
        first = max(0, (start - pad) // q * q)
        last = min(small, -(-(start + length + pad) // q) * q)
        sides.append((first, last, first * p // q, last * p // q))
    (x0, x1, px0, px1), (y0, y1, py0, py1) = sides
    return (x0, y0, x1, y1), (px0, py0, px1, py1)


def _stretch(piece: dict, windows: tuple[tuple, tuple]) -> np.ndarray:
    """A piece inside its window at the picture's size, as float RGBA. Stretched premultiplied with bicubic
    interpolation so upscaling from 512 px stays smooth and halo-free."""
    (x0, y0, x1, y1), (px0, py0, px1, py1) = windows
    small = np.zeros((y1 - y0, x1 - x0, 4), np.float32)
    x, y, w, h = piece["place"]
    small[y - y0 : y - y0 + h, x - x0 : x - x0 + w] = piece["pixels"].astype(np.float32) / 255
    size = (px1 - px0, py1 - py0)
    if small.shape[1] == size[0] and small.shape[0] == size[1]:
        return small
    interp = cv2.INTER_CUBIC if piece.get("kind") == "cutout" else cv2.INTER_LINEAR
    alpha = np.clip(cv2.resize(small[..., 3], size, interpolation=interp), 0, 1)
    multiplied = cv2.resize(small[..., :3] * small[..., 3:4], size, interpolation=interp)
    rgb = np.where(alpha[..., None] > 1e-4, multiplied / np.maximum(alpha[..., None], 1e-4), 0)
    return np.concatenate([np.clip(rgb, 0, 1), alpha[..., None]], axis=2).astype(np.float32)


def _z_order_swap_mask(
    index: int,
    pieces: list[dict],
    stretched: list[np.ndarray],
    windows: list[tuple[tuple, tuple]],
    target: np.ndarray,
) -> np.ndarray:
    """Detect pixels where a foreground piece listed BEHIND `index` actually overlaps ON TOP of `index` in the
    original picture (its RGB explains `target` significantly better than `index`'s RGB does)."""
    px0, py0, px1, py1 = windows[index][1]
    h, w = py1 - py0, px1 - px0
    swapped_total = np.zeros((h, w), bool)
    piece = pieces[index]
    if piece.get("kind") in ("photo", "background"):
        return swapped_total

    my_layer = piece["layer"]
    my_rgba = stretched[index]
    my_a = my_rgba[..., 3]
    shows = target[py0:py1, px0:px1]
    my_err = None

    for other_idx, other in enumerate(pieces):
        if other_idx == index or other["layer"] <= my_layer or other.get("kind") in ("photo", "background"):
            continue
        ox0, oy0, ox1, oy1 = windows[other_idx][1]
        ix0, iy0 = max(px0, ox0), max(py0, oy0)
        ix1, iy1 = min(px1, ox1), min(py1, oy1)
        if ix1 <= ix0 or iy1 <= iy0:
            continue
        my_sl = (slice(iy0 - py0, iy1 - py0), slice(ix0 - px0, ix1 - px0))
        ot_sl = (slice(iy0 - oy0, iy1 - oy0), slice(ix0 - ox0, ix1 - ox0))
        oth_rgba = stretched[other_idx][ot_sl]
        overlap = (my_a[my_sl] > 0.05) & (oth_rgba[..., 3] > 0.25)
        if int(overlap.sum()) < 20:
            continue
        if my_err is None:
            my_err = cv2.GaussianBlur(np.abs(my_rgba[..., :3] - shows).mean(axis=2), (0, 0), 2.5)
        oth_err = cv2.GaussianBlur(np.abs(oth_rgba[..., :3] - shows[my_sl]).mean(axis=2), (0, 0), 2.5)
        swapped = overlap & ((my_err[my_sl] - oth_err) > SWAP_ERR_MARGIN)
        if int(swapped.sum()) >= 20:
            swapped_d = cv2.dilate(swapped.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) > 0
            swapped_total[my_sl] |= swapped_d
    return swapped_total


def _restore(
    index: int,
    pieces: list[dict],
    stretched: list[np.ndarray],
    windows: list[tuple[tuple, tuple]],
    target: np.ndarray,
    clear: np.ndarray,
) -> dict:
    piece = pieces[index]
    window = windows[index][1]
    px0, py0, px1, py1 = window
    shows = target[py0:py1, px0:px1]
    rgba = stretched[index]
    alpha = rgba[..., 3]
    cover = 1 - clear[py0:py1, px0:px1]

    # Include any z-order-swapped overlapping foreground props as effective occlusion.
    swapped = _z_order_swap_mask(index, pieces, stretched, windows, target)
    if swapped.any():
        cover = np.where(swapped, 1.0, cover)

    if piece.get("kind") == "cutout":
        return _restore_cutout(rgba, shows, cover, window)

    # Flat-coloured pieces (text, shape, graphic, logo), `other`, and backdrop.
    weight = _ramp(alpha >= SOLID, EDGE_PX) * _ramp(cover <= FREE, COVER_PX)
    shown = weight > 0.99
    rgb = rgba[..., :3]
    kind = piece.get("kind", "")
    foreign = _foreign_paste_mask(rgb, alpha, shows, shown, kind, cover=cover)
    if foreign.any():
        shown_clean = shown & ~foreign
        if shown_clean.any():
            rgb = np.clip(rgb + _colour_difference(shows - rgb, shown_clean), 0, 1)
        elif shown.any():
            rgb = np.clip(rgb + _colour_difference(shows - rgb, shown), 0, 1)
        weight = weight * np.clip(1.0 - cv2.GaussianBlur(foreign.astype(np.float32), (0, 0), 1.5), 0.0, 1.0)
    elif shown.any():
        rgb = np.clip(rgb + _colour_difference(shows - rgb, shown), 0, 1)
    rgb = weight[..., None] * shows + (1 - weight[..., None]) * rgb

    ys, xs = np.nonzero(alpha > 0)
    x0, y0, x1, y1 = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1) if len(xs) else (0, 0, 1, 1)
    pixels = np.concatenate([rgb, alpha[..., None]], axis=2)[y0:y1, x0:x1]
    out = {
        "place": [px0 + x0, py0 + y0, x1 - x0, y1 - y0],
        "pixels": (np.clip(pixels, 0, 1) * 255 + 0.5).astype(np.uint8),
        "model": (np.clip(rgba[y0:y1, x0:x1], 0, 1) * 255 + 0.5).astype(np.uint8),
    }
    if foreign.any():
        out["protect"] = foreign[y0:y1, x0:x1]
    return out


def _foreign_paste_mask(
    rgb: np.ndarray,
    alpha: np.ndarray,
    shows: np.ndarray,
    shown: np.ndarray,
    kind: str,
    cover: np.ndarray | None = None,
) -> np.ndarray:
    """Detect pixels where `shows` (original ad) contains a foreign front/neighbor object (e.g. missing front text
    on a clean panel, a hand poking across a yellow shape, a white curve or bottle cap on a flat panel, or an
    unplanned gold frame on a flat navy backdrop) that Ming intentionally did NOT draw on this layer.

    Only triggers where Ming's own RGB is locally smooth (low spatial gradient inside solid pixels) AND `shows`
    jumps dramatically away from Ming's color-aligned RGB, so legitimate multi-color artwork and crisp photo
    textures are never blocked.
    """
    h, w = alpha.shape
    if kind not in ("shape", "graphic", "logo", "other", "background", "photo"):
        return np.zeros((h, w), bool)
    solid = alpha >= 0.85
    if int(solid.sum()) < 100:
        return np.zeros((h, w), bool)

    # Extrapolate solid RGB slightly outward so edge pixels of flat shapes keep pure interior color & ~0 gradient.
    solid_f = solid.astype(np.float32)
    ws = cv2.GaussianBlur(solid_f, (0, 0), 4.0)
    num = cv2.GaussianBlur(rgb * solid_f[..., None], (0, 0), 4.0)
    fill_ext = np.where(ws[..., None] > 1e-3, num / np.maximum(ws[..., None], 1e-3), rgb)
    rgb_ext = np.where(solid[..., None], rgb, fill_ext)

    # Measure Ming's local RGB smoothness (max channel gradient, smoothed).
    grad_max = np.zeros((h, w), np.float32)
    for c in range(3):
        gx = cv2.Sobel(rgb_ext[..., c], cv2.CV_32F, 1, 0, ksize=3) / 4.0
        gy = cv2.Sobel(rgb_ext[..., c], cv2.CV_32F, 0, 1, ksize=3) / 4.0
        grad_max = np.maximum(grad_max, np.hypot(gx, gy))
    ming_grad = cv2.GaussianBlur(grad_max, (0, 0), 2.0)

    # Robust global color-shift alignment using median difference on shown pixels.
    if int(shown.sum()) >= 50:
        med = np.median((shows - rgb_ext)[shown], axis=0).astype(np.float32)
        med = np.clip(med, -0.15, 0.15)
    else:
        med = np.zeros(3, np.float32)
    aligned = np.clip(rgb_ext + med, 0.0, 1.0)
    diff = np.abs(shows - aligned)

    is_bg = kind in ("background", "photo")
    grad_thr = 0.045 if is_bg else 0.065
    max_thr = 0.22 if is_bg else 0.16
    mean_thr = 0.13 if is_bg else 0.09
    foreign = solid & (ming_grad < grad_thr) & (diff.max(axis=2) > max_thr) & (diff.mean(axis=2) > mean_thr)
    # On smooth flat backdrops (e.g. 0149 green wall), also block subtle letter-edge drop-shadow/glow rims
    # near front occluders from being baked into the clean backdrop.
    if is_bg and cover is not None and (cover > FREE).any():
        near_front = (
            cv2.dilate((cover > FREE).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21))) > 0
        )
        glow_rim = solid & near_front & (ming_grad < 0.035) & (diff.max(axis=2) > 0.045)
        foreign = foreign | glow_rim
    if int(foreign.sum()) < 12:
        return np.zeros((h, w), bool)
    # Dilate to cover anti-aliased fringes of missing text / hands / curves.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    return cv2.dilate(foreign.astype(np.uint8), kernel) > 0


def _restore_cutout(
    rgba: np.ndarray,
    shows: np.ndarray,
    cover: np.ndarray,
    window: tuple[int, int, int, int],
) -> dict:
    """Shadow-safe cutout restoration:
    - Solid unoccluded interiors (`alpha >= 0.96`) -> exact full-res `shows`
    - Anti-aliased rims and soft shadows (`alpha < 0.96`) -> smooth Ming alpha & RGB
    - Occluded / z-order-swapped regions -> color-harmonized Ming inpaint
    """
    px0, py0, _, _ = window
    a_ming = rgba[..., 3]
    rgb_ming = rgba[..., :3]

    # Dilated front + z-order-swap occlusion mask (catches text anti-aliasing fringes over soft fades).
    occ_dil = cv2.dilate((cover > 0.03).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0

    vis_solid = (a_ming >= 0.92) & (~occ_dil)
    if int(vis_solid.sum()) > 50:
        rgb_harm = np.clip(rgb_ming + _colour_difference(shows - rgb_ming, vis_solid), 0, 1)
    else:
        rgb_harm = rgb_ming

    # Keep Ming's smooth anti-aliased (or bicubic-upscaled) alpha directly — guided filtering transfers
    # background grain into the silhouette, and outward FG decontamination paints white clouds onto
    # adjacent dark drop shadows (e.g. bright bottle shoulder over dark shadow at both 1024px & 512px).
    a_final = a_ming.copy()
    dist_unocc = cv2.distanceTransform((~occ_dil).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    w_unocc = np.clip((dist_unocc - 1.5) / 3.0, 0.0, 1.0)
    w_solid = np.clip((a_final - 0.88) / 0.08, 0.0, 1.0)
    w_rim = np.clip((a_final - 0.70) / 0.18, 0.0, 1.0)
    rim_rgb = w_rim[..., None] * rgb_harm + (1.0 - w_rim[..., None]) * rgb_ming
    unocc_rgb = w_solid[..., None] * shows + (1.0 - w_solid[..., None]) * rim_rgb
    rgb_final = np.where(
        (a_final < 0.70)[..., None],
        rgb_ming,
        w_unocc[..., None] * unocc_rgb + (1.0 - w_unocc[..., None]) * rgb_harm,
    )

    ys, xs = np.nonzero(a_final > 0)
    x0, y0, x1, y1 = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1) if len(xs) else (0, 0, 1, 1)
    pixels = np.concatenate([np.clip(rgb_final, 0, 1), np.clip(a_final, 0, 1)[..., None]], axis=2)[y0:y1, x0:x1]
    return {
        "place": [px0 + x0, py0 + y0, x1 - x0, y1 - y0],
        "pixels": (np.clip(pixels, 0, 1) * 255 + 0.5).astype(np.uint8),
        "model": (np.clip(rgba[y0:y1, x0:x1], 0, 1) * 255 + 0.5).astype(np.uint8),
    }


def _stretched_box(turned: dict | None, kx: float, ky: float) -> dict | None:
    """A turned box of the working size in the picture's pixels: its centre stretched, each side by how much the
    stretch lengthens its direction, and its angle (clockwise, y down) turned as the stretch turns it. The angle
    is held within -45 to 45 degrees: the stretch can turn an angle of 45 a little past that."""
    if turned is None:
        return None
    turn = math.radians(turned["angle"])
    along = math.hypot(kx * math.cos(turn), ky * math.sin(turn))
    across = math.hypot(kx * math.sin(turn), ky * math.cos(turn))
    angle = math.degrees(math.atan2(ky * math.sin(turn), kx * math.cos(turn)))
    return {
        "cx": round(turned["cx"] * kx, 1),
        "cy": round(turned["cy"] * ky, 1),
        "width": round(turned["width"] * along, 1),
        "height": round(turned["height"] * across, 1),
        "angle": round(max(-45.0, min(45.0, angle)), 1),
    }


def _ramp(mask: np.ndarray, edge: int) -> np.ndarray:
    """0 outside the mask and within `edge` pixels of its outside, rising to 1 over BLEND_PX pixels further in."""
    distance = cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    return np.clip((distance - edge) / BLEND_PX, 0, 1)


def _colour_difference(difference: np.ndarray, shown: np.ndarray) -> np.ndarray:
    """The picture minus the split model's pixels, measured where the piece shows the picture and carried into
    the rest of the window: a weighted blur at each of MATCH_REACHES, the shortest reach with enough of the picture
    around deciding, then smoothed once more."""
    height, width = shown.shape
    small = (max(1, round(width / MATCH_SCALE)), max(1, round(height / MATCH_SCALE)))
    known = _padded(cv2.resize(shown.astype(np.float32), small, interpolation=cv2.INTER_AREA))
    measured = _padded(cv2.resize(difference * shown[..., None], small, interpolation=cv2.INTER_AREA))
    carried = np.zeros_like(measured)
    filled = np.zeros(known.shape, bool)
    for reach in MATCH_REACHES:
        share = cv2.GaussianBlur(known, (0, 0), reach / MATCH_SCALE, borderType=cv2.BORDER_CONSTANT)
        total = cv2.GaussianBlur(measured, (0, 0), reach / MATCH_SCALE, borderType=cv2.BORDER_CONSTANT)
        fill = ~filled & (share > MATCH_ENOUGH)
        carried[fill] = total[fill] / share[fill][..., None]
        filled |= fill
    carried = cv2.GaussianBlur(carried, (0, 0), MATCH_REACHES[1] / MATCH_SCALE, borderType=cv2.BORDER_CONSTANT)
    return cv2.resize(
        carried[MATCH_PAD:-MATCH_PAD, MATCH_PAD:-MATCH_PAD], (width, height), interpolation=cv2.INTER_LINEAR
    )


def _padded(values: np.ndarray) -> np.ndarray:
    """An array of pixels with MATCH_PAD pixels of zeros around it."""
    pad = ((MATCH_PAD, MATCH_PAD), (MATCH_PAD, MATCH_PAD)) + (((0, 0),) if values.ndim == 3 else ())
    return np.pad(values, pad)
