"""Cleanup: ghosts, stray copies, leaked backdrop slabs, and fake floating veils leave the split layers.

Every split layer before the backdrop is cleaned, back to front, so each is judged against the cleaned layers
behind it. The backdrop itself is never altered. Four passes, all at the split's working size:

0. Occluded ghost layers. A non-backdrop layer whose visible alpha share is tiny (< GHOST_VIS_MAX) and whose
   removal keeps or improves match to the picture (delta <= GHOST_ERR_TOL) is cleared completely.
1. Shadow-safe outside-box cleanup. Connected soft shadows (alpha < SOLID_SHADOW_SPLIT joined through alpha >
   ALPHA_FLOOR to a planned part of this layer) are NEVER clipped to the part's box. Only disconnected stray
   components or solid blobs outside every padded box are judged; real detached shadows and layer-shifted parts
   that improve the picture stay, while fake floating veils and stray patches leave.
2. Copies of what is behind & leaked opaque backdrop slabs.
   - Solid areas outside every front part's box matching what is behind leave cleanly.
   - When an optional semantic `segment_object` callback (e.g. MultiMatte) is supplied and a cutout layer
     shows a leaked opaque floor/backdrop slab, pixels outside the segmented object mask are de-baked: lit
     backdrop becomes transparent (alpha = 0) and shadowed backdrop becomes pure transparent black shadow
     (RGB = 0, alpha = 1 - lum(I / B)).
3. Soft alpha matching. Faint over-dark veils are softened toward the picture, while connected cast/drop shadows
   of shadowed parts are protected from being crushed.
"""

from collections.abc import Callable

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

# The padding around a planned part's box: this share of the layer's long side, and this share of the box's own.
PAD_OF_LAYER = 0.02
PAD_OF_BOX = 0.10
# More padding for a part with a shadow, as a share of the layer's long side.
SHADOW_PAD_OF_LAYER = 0.04
# The side of the window, in pixels, that differences from the picture are averaged over.
ERROR_WINDOW = 7
# What lies outside the boxes stays only when it brings the stacked layers this much closer to the picture (0 to 1).
KEEP_GAIN = 0.015
# Subtle real detached shadows (e.g. floating oval under a sneaker) stay at a gentler gain threshold.
DETACHED_SHADOW_GAIN = 0.003
# Alpha separating solid foreground from soft cast/drop shadows (connected pixels below this stay unclipped).
SOLID_SHADOW_SPLIT = 0.72
# A copy of what is behind: a solid area that differs from the layers behind by less than COPY_DIFFERENCE (mean of
# RGB, 0 to 1, averaged over a window of COPY_WINDOW pixels), covers at least COPY_MIN_SHARE of the layer, and has at
# least COPY_OUTSIDE of itself outside the box of every part in front of the backdrop.
COPY_DIFFERENCE = 0.04
COPY_WINDOW = 5
COPY_MIN_SHARE = 0.001
COPY_OUTSIDE = 0.5
# Occluded ghost layer detection thresholds.
GHOST_MIN_SOLID_PX = 200
GHOST_VIS_MAX = 0.18
GHOST_ERR_TOL = 0.5 / 255.0
# Empty trailing layer threshold (matches cutout.py / check.py).
EMPTY_LAYER = 0.005
# Alpha below this is soft: a shadow, glow, fade or veil, which is matched to the picture.
SOFT_MAX = 0.9
# Minimum scale factor applied to connected shadows of parts with shadow != "none" so subtle shadows aren't crushed.
CONNECTED_SHADOW_FLOOR = 0.75
# The side of the window, in pixels, over which a soft area's strength is compared with the picture's.
SOFT_WINDOW = 25
# Soft pixels within this many pixels of solid ones are the solid thing's own edge and are left alone.
EDGE_PX = 2
# The matching fades in over this many pixels beyond that edge.
RAMP_PX = 4
# Alpha at or below this shows nothing.
ALPHA_FLOOR = 0.03
# Near-zero alpha stays within this share of the layer's long side of alpha of at least TAIL_ANCHOR.
TAIL_OF_LAYER = 0.03
TAIL_ANCHOR = 0.1

SegmentObjectFn = Callable[[np.ndarray, tuple[int, int, int, int], str], np.ndarray | None]


def clean_layers(
    picture: Image.Image,
    parts: list[dict],
    layers: list[np.ndarray],
    *,
    segment_object: SegmentObjectFn | None = None,
) -> list[np.ndarray]:
    """The split layers, cleaned in place and given back.

    picture: the picture at its own size. parts: the planned parts, each {"id", "kind", "shadow", "layer" (1 is
    the top one), "box": (left, top, right, bottom) in the picture's pixels}. layers: the split layers, top first,
    as float RGBA arrays (0 to 1) at the working size. segment_object: optional semantic mask callback
    (rgb_u8, box_xyxy, name) -> float32 mask in [0, 1] used to cleanly de-bake leaked opaque backdrop slabs.
    """
    height, width = layers[0].shape[:2]
    sx, sy = width / picture.width, height / picture.height
    target = np.asarray(picture.convert("RGB").resize((width, height), Image.BILINEAR)).astype(np.float32) / 255
    count = len(layers)

    # Identify true backdrop (frontmost layer behind which trailing layers are empty).
    back = count
    while back > 1 and (layers[back - 1][..., 3] > 0.5).mean() < EMPTY_LAYER:
        back -= 1

    # 0. Occluded ghost layer pruning: clear non-backdrop layers almost completely hidden behind front layers
    #    whose removal does not worsen reconstruction against the picture.
    _drop_occluded_ghost_layers(target, layers, back)

    # The unpadded boxes of every part but the backdrop's: a real thing sits inside its own box.
    front_parts = [part for part in parts if part["kind"] not in ("photo", "background")]
    in_a_box = boxes_mask(front_parts, sx, sy, width, height, pad=0) > 0

    # The layers behind the one at hand, drawn over each other as they come out of the cleaning.
    behind = over(layers[back - 1 :])
    for number in range(back - 1, 0, -1):
        layer = layers[number - 1]
        if (layer[..., 3] > ALPHA_FLOOR).sum() == 0:
            continue
        mine = [part for part in parts if part["layer"] == number]
        has_shadow_part = any(part.get("shadow", "none") != "none" for part in mine)
        in_front = np.zeros((height, width), np.float32)
        for other in range(number - 1):
            in_front = 1 - (1 - in_front) * (1 - layers[other][..., 3])
        alpha = layer[..., 3].copy()
        a = layer[..., 3:4]
        with_layer = layer[..., :3] * a + behind * (1 - a)
        window = (ERROR_WINDOW, ERROR_WINDOW)
        gain = cv2.blur(np.abs(behind - target).mean(axis=2), window) - cv2.blur(
            np.abs(with_layer - target).mean(axis=2), window
        )
        shown = (1 - in_front) > 0.5

        # 1. Shadow-safe outside-box cleanup.
        padded = cv2.GaussianBlur(boxes_mask(mine, sx, sy, width, height), (0, 0), 3)
        unpadded = boxes_mask(mine, sx, sy, width, height, pad=0) > 0
        seen_mask = alpha > ALPHA_FLOOR
        area_count, areas = cv2.connectedComponents(seen_mask.astype(np.uint8), connectivity=8)
        connected_to_part = np.zeros((height, width), bool)
        if area_count > 1:
            touches = np.zeros(area_count, bool)
            touches[np.unique(areas[unpadded & (areas > 0)])] = True
            touches[0] = False
            connected_to_part = touches[areas]

        # Connected soft shadows (alpha < SOLID_SHADOW_SPLIT joined to a part of this layer) are NEVER clipped to
        # the padded box! Only disconnected components or solid stray pixels outside the padded box are judged.
        disconnected = seen_mask & ~connected_to_part
        solid_outside = (padded < 0.5) & (alpha >= SOLID_SHADOW_SPLIT)
        outside = disconnected | solid_outside

        stray = np.zeros((height, width), bool)
        if outside.any():
            out_count, out_labels = cv2.connectedComponents(outside.astype(np.uint8), connectivity=8)
            if out_count > 1:
                flat = out_labels.ravel()
                sizes = np.bincount(flat, minlength=out_count).astype(np.float32)
                seen_cnt = np.bincount(flat, weights=shown.astype(np.float32).ravel(), minlength=out_count)
                gained = np.bincount(
                    flat, weights=np.where(shown, gain, 0.0).astype(np.float32).ravel(), minlength=out_count
                ) / np.maximum(seen_cnt, 1.0)
                solid_cnt = np.bincount(flat, weights=(alpha >= 0.5).astype(np.float32).ravel(), minlength=out_count)
                # Real layer-shifted parts stay at KEEP_GAIN; subtle detached shadows (no solid core, on a layer
                # with a shadowed part) stay at the gentler DETACHED_SHADOW_GAIN so floating shadows survive while
                # fake floating grey veils (gain <= 0.003) are removed.
                min_gain = np.where((solid_cnt == 0) & has_shadow_part, DETACHED_SHADOW_GAIN, KEEP_GAIN)
                stays = (seen_cnt >= 0.3 * sizes) & (gained > min_gain)
                stays[0] = True
                stray = ~stays[out_labels]

        # 1b. Optional semantic leaked-backdrop-slab de-baking (e.g. IKEA chair grey floor, Stillnest beige shelf,
        #     croissant orange table). Runs BEFORE Pass 2 removes lit backdrop copies so connected shadowed floor
        #     slabs (whose lit floor neighbor is still intact) are de-baked cleanly into transparent black shadow.
        if segment_object is not None:
            solid_here = layer[..., 3] > 0.5
            present_cutouts = []
            for part in front_parts:
                if part["kind"] != "cutout":
                    continue
                x0, y0, x1, y1 = (
                    max(0, int(part["box"][0] * sx)),
                    max(0, int(part["box"][1] * sy)),
                    min(width, int(np.ceil(part["box"][2] * sx))),
                    min(height, int(np.ceil(part["box"][3] * sy))),
                )
                area = max(1, (x1 - x0) * (y1 - y0))
                fill = float(solid_here[y0:y1, x0:x1].sum()) / area
                min_fill = 0.08 if part["layer"] == number else 0.45
                if fill >= min_fill:
                    present_cutouts.append(part)
            if present_cutouts:
                # Protect only non-cutout shapes/logos/graphics planned on THIS layer (e.g. 0115 edge-band).
                # Never protect text or other layers' boxes (otherwise a leaked floor behind L1 text like 0040
                # "A little space to breathe" or L2 badges like 0071/0106 gets stamped as a solid rectangle!).
                non_cutout_parts = [p for p in mine if p["kind"] not in ("cutout", "text")]
                if _debake_leaked_backdrop_slab(
                    layer, behind, present_cutouts, sx, sy, segment_object, non_cutout_parts=non_cutout_parts
                ):
                    alpha = layer[..., 3].copy()

        # 2. Copies of the layers behind, mostly outside the box of every part in front of the backdrop.
        difference = cv2.blur(np.abs(layer[..., :3] - behind).mean(axis=2), (COPY_WINDOW, COPY_WINDOW))
        same = (
            cv2.morphologyEx(
                ((alpha > 0.5) & (difference < COPY_DIFFERENCE) & ~stray).astype(np.uint8),
                cv2.MORPH_OPEN,
                np.ones((5, 5), np.uint8),
            )
            > 0
        )
        copies = np.zeros((height, width), bool)
        if same.any():
            c_count, c_labels = cv2.connectedComponents(same.astype(np.uint8), connectivity=4)
            if c_count > 1:
                flat = c_labels.ravel()
                sizes = np.bincount(flat, minlength=c_count).astype(np.float32)
                outside_cnt = np.bincount(flat, weights=(~in_a_box).astype(np.float32).ravel(), minlength=c_count)
                share_outside = outside_cnt / np.maximum(sizes, 1.0)
                drop = (sizes >= COPY_MIN_SHARE * width * height) & (share_outside >= COPY_OUTSIDE)
                drop[0] = False
                if drop.any():
                    copies = drop[c_labels]
                    copies = (
                        (cv2.dilate(copies.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
                        & (alpha > 0)
                        & (difference < COPY_DIFFERENCE * 2)
                    )

        # Remove stray and copies together with gentle feathering.
        removed = stray | copies
        if removed.any():
            k3 = np.ones((3, 3), np.uint8)
            removed_u8 = removed.astype(np.uint8)
            removed_u8 = cv2.morphologyEx(removed_u8, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8)) | removed_u8
            removed_u8 = cv2.dilate(removed_u8, k3, iterations=2)
            layer[..., 3] = alpha * np.clip(1 - cv2.GaussianBlur(removed_u8.astype(np.float32), (0, 0), 1.0), 0, 1)

        # 3. Soft alpha matched to the picture (protecting connected cast/drop shadows from being crushed).
        from_solid = distance(layer[..., 3] < SOFT_MAX)
        soft = (layer[..., 3] > ALPHA_FLOOR) & (layer[..., 3] < SOFT_MAX) & (from_solid > EDGE_PX)
        if soft.sum() > 30:
            in_front_box = boxes_mask([part for part in parts if part["layer"] < number], sx, sy, width, height, 4) > 0
            judged = (soft & shown & ~in_front_box).astype(np.float32)
            a = layer[..., 3:4]
            change = layer[..., :3] * a + behind * (1 - a) - behind
            wanted = target - behind
            window = (SOFT_WINDOW, SOFT_WINDOW)
            weight = cv2.blur(judged, window)
            change_here = cv2.blur(change * judged[..., None], window) / (weight[..., None] + 1e-6)
            wanted_here = cv2.blur(wanted * judged[..., None], window) / (weight[..., None] + 1e-6)
            strength = np.linalg.norm(change_here, axis=2)
            wanted_strength = (wanted_here * change_here).sum(axis=2) / (strength + 1e-6)
            known = weight > 0.05
            ratio = np.where(known, np.clip(wanted_strength / np.maximum(strength, 1e-4), 0, 1), 0).astype(np.float32)
            wide = (3 * SOFT_WINDOW, 3 * SOFT_WINDOW)
            known_around = cv2.blur(known.astype(np.float32), wide)
            around = np.where(known_around > 0.01, cv2.blur(ratio, wide) / (known_around + 1e-6), 1.0)
            factor = cv2.GaussianBlur(np.where(known, ratio, around).astype(np.float32), (0, 0), 4)
            if has_shadow_part:
                factor = np.where(connected_to_part, np.maximum(factor, CONNECTED_SHADOW_FLOOR), factor)
            ramp = np.clip((from_solid - EDGE_PX) / RAMP_PX, 0, 1)
            scale = 1 - ramp * (1 - np.clip(factor, 0, 1))
            layer[..., 3] = np.where(soft, layer[..., 3] * scale, layer[..., 3])
        behind = layer[..., :3] * layer[..., 3:4] + behind * (1 - layer[..., 3:4])

    # Near-zero alpha far from anything a layer shows is cleared; the fading end of a shadow stays.
    for number in range(1, back):
        alpha = layers[number - 1][..., 3]
        if (alpha > 0).any():
            near = distance(alpha < TAIL_ANCHOR) <= TAIL_OF_LAYER * max(width, height)
            alpha[(alpha < ALPHA_FLOOR) & ~near] = 0

    return layers


def _drop_occluded_ghost_layers(target: np.ndarray, layers: list[np.ndarray], back: int) -> None:
    """Zero out non-backdrop layers that are almost completely occluded (< GHOST_VIS_MAX) and whose removal
    does not meaningfully worsen full-stack reconstruction error against `target`."""
    if back <= 2:
        return
    h, w = target.shape[:2]
    active = list(range(back))
    full_err = np.abs(over([layers[i] for i in active]) - target).mean(axis=2)
    front_cov = np.zeros((h, w), np.float32)

    for li in range(back - 1):
        a = layers[li][..., 3]
        solid_px = int((a > 0.5).sum())
        if solid_px > GHOST_MIN_SOLID_PX:
            vis = float((a * (1.0 - front_cov)).sum() / max(1e-6, float(a.sum())))
            if vis < GHOST_VIS_MAX:
                cand_err = np.abs(over([layers[j] for j in active if j != li]) - target).mean(axis=2)
                foot = a > 0.1
                delta = float(cand_err[foot].mean() - full_err[foot].mean())
                if delta <= GHOST_ERR_TOL:
                    layers[li][...] = 0.0
                    active.remove(li)
                    full_err = cand_err
                    continue
        front_cov = 1.0 - (1.0 - front_cov) * (1.0 - a)


def _has_leaked_backdrop_slab(layer: np.ndarray, behind: np.ndarray) -> bool:
    """Strict pre-filter: True ONLY when a substantial UNSHADOWED (lit) opaque backdrop slab
    (alpha > 0.65, |rgb - behind| < 0.08, >= 1200 px or >= 3% of solid area) touches the outer perimeter
    of the layer's opaque mask. Prevents false triggers on clean cutouts, bottle caps, or framed photos!"""
    a = layer[..., 3]
    opaque = a > 0.65
    solid_px = int(opaque.sum())
    if solid_px < 1500:
        return False
    rgb_s = cv2.GaussianBlur(layer[..., :3], (0, 0), 1.5)
    beh_s = cv2.GaussianBlur(behind, (0, 0), 1.5)
    diff = np.abs(rgb_s - beh_s).max(axis=2)
    diff_mean = np.abs(rgb_s - beh_s).mean(axis=2)
    lit_match = opaque & (diff < 0.085) & (diff_mean < 0.055)
    lit_open = cv2.morphologyEx(lit_match.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
    lit_px = int(lit_open.sum())
    if lit_px < max(900, int(0.025 * solid_px)):
        return False
    # Must touch the outer boundary of the opaque mask (or canvas edge)
    bg_outside = cv2.dilate((a < 0.15).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    bg_outside[0, :] = bg_outside[-1, :] = bg_outside[:, 0] = bg_outside[:, -1] = True
    return int((lit_open & bg_outside).sum()) >= 25


def _decontaminate_fg(rgb: np.ndarray, alpha: np.ndarray, edge_band: np.ndarray) -> np.ndarray:
    """Extrapolate pure foreground color from solid interior (alpha >= 0.90) into anti-aliased edge pixels."""
    solid = (alpha >= 0.90).astype(np.float32)
    if float(solid.sum()) < 20:
        return rgb.copy()
    fg_est = rgb.copy()
    filled = solid > 0.5
    for sigma in (2.0, 5.0, 12.0):
        ws = cv2.GaussianBlur(solid, (0, 0), sigma)
        num = cv2.GaussianBlur(rgb * solid[..., None], (0, 0), sigma)
        need = edge_band & (~filled) & (ws > 1e-3)
        if need.any():
            fg_est[need] = np.clip(num[need] / ws[need][..., None], 0.0, 1.0)
            filled |= need
    out = rgb.copy()
    t = np.clip((alpha - 0.85) / 0.10, 0.0, 1.0)
    mix = edge_band & (alpha < 0.95) & (alpha > 0.01)
    out[mix] = t[mix][..., None] * rgb[mix] + (1.0 - t[mix][..., None]) * fg_est[mix]
    return out


def _debake_leaked_backdrop_slab(
    layer: np.ndarray,
    behind: np.ndarray,
    cutout_parts: list[dict],
    sx: float,
    sy: float,
    segment_object: SegmentObjectFn,
    *,
    non_cutout_parts: list[dict] | None = None,
) -> bool:
    """Use a continuous high-res object matte (MultiMatte) to isolate the true cutout foreground, then
    composite continuous decontaminated Object OVER de-baked transparent black cast shadow (zero outward dilation,
    zero halo). Returns True when a leaked backdrop slab was de-baked."""
    if not _has_leaked_backdrop_slab(layer, behind):
        return False
    h, w = layer.shape[:2]
    a_ming = layer[..., 3].copy()
    # Composite layer over clean behind so the matte model sees natural context, and union all cutout parts on layer.
    comp_rgb = (np.clip(layer[..., :3] * a_ming[..., None] + behind * (1.0 - a_ming[..., None]), 0, 1) * 255).astype(
        np.uint8
    )
    a_obj = np.zeros((h, w), np.float32)
    got_any = False
    for part in cutout_parts:
        left, top, right, bottom = part["box"]
        box = (
            max(0, int(left * sx)),
            max(0, int(top * sy)),
            min(w, int(np.ceil(right * sx))),
            min(h, int(np.ceil(bottom * sy))),
        )
        name = part.get("name") or part["id"].replace("_", " ")
        mask = segment_object(comp_rgb, box, name)
        if mask is not None and mask.shape == (h, w):
            # Fill interior holes strictly inside the solid core (never dilating outward onto floor/slab pixels).
            filled = ndimage.binary_fill_holes(mask > 0.55)
            cur = np.where(filled, np.maximum(mask, 0.95), mask).astype(np.float32)
            a_obj = np.maximum(a_obj, np.clip(cur, 0.0, 1.0))
            got_any = True
    if not got_any or (a_obj > 0.5).sum() < 200:
        return False

    # Never de-bake solid non-cutout shapes/logos/graphics (e.g. 0115 edge-band) that share this layer.
    if non_cutout_parts:
        nc_mask = boxes_mask(non_cutout_parts, sx, sy, w, h, 2) > 0.5
        a_obj = np.where(nc_mask & (a_ming > 0.5), np.maximum(a_obj, a_ming), a_obj)

    rgb = layer[..., :3].copy()
    rgb_s = cv2.GaussianBlur(rgb, (0, 0), 1.5)
    beh_s = cv2.GaussianBlur(behind, (0, 0), 1.5)
    k_est = np.clip((rgb_s * beh_s).sum(axis=2) / np.maximum((beh_s * beh_s).sum(axis=2), 1e-4), 0.15, 1.05)
    shad_resid = np.abs(rgb_s - k_est[..., None] * beh_s).max(axis=2)
    diff = np.abs(rgb_s - beh_s).max(axis=2)

    not_core = (a_obj < 0.90) & (a_ming > 0.15)
    if not_core.sum() < 250:
        return False
    lit_slab = not_core & (diff < 0.09)
    shad_slab = not_core & (k_est >= 0.18) & (k_est <= 0.96) & (shad_resid < 0.085)
    cand = lit_slab | shad_slab

    # Only accept slab components that are connected to a real lit backdrop region (>= 250 lit px) and touch
    # the outer boundary (prevents ever biting into an unsegmented solid object or framed photo!).
    n_cc, cc_lbl = cv2.connectedComponents(cand.astype(np.uint8), connectivity=8)
    if n_cc <= 1:
        return False
    flat = cc_lbl.ravel()
    lit_cnt = np.bincount(flat, weights=lit_slab.astype(np.float32).ravel(), minlength=n_cc)
    bg_outside = cv2.dilate((a_ming < 0.15).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    bg_outside[0, :] = bg_outside[-1, :] = bg_outside[:, 0] = bg_outside[:, -1] = True
    perim_cnt = np.bincount(flat, weights=(cand & bg_outside).astype(np.float32).ravel(), minlength=n_cc)
    accept = (lit_cnt >= 250) & (perim_cnt >= 15)
    accept[0] = False
    if not accept.any():
        return False
    is_slab = accept[cc_lbl]

    # Expand slab domain right up to the object's sub-pixel edge so anti-aliased boundary pixels are decontaminated.
    slab_zone = (cv2.dilate(is_slab.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (a_ming > 0.02)
    w_zone = cv2.GaussianBlur(slab_zone.astype(np.float32), (0, 0), 2.0)

    # Pure de-baked shadow alpha: require genuine floor darkening (k_est < 0.85, a_shad >= 0.05) AND
    # keep only shadow components connected to the segmented object so real long cast shadows (e.g. IKEA chair)
    # stay completely unclipped while slight lit-floor tint drift (Stillnest) and disconnected outer rings (Nykaa)
    # become strictly transparent.
    a_shad = np.where(
        (diff < 0.085) | (k_est >= 0.85),
        0.0,
        np.clip((0.88 - k_est) / 0.88, 0.0, 0.85) * a_ming,
    ).astype(np.float32)
    a_shad = np.where(a_shad < 0.05, 0.0, a_shad)
    if (a_shad > 0).any():
        obj_near = cv2.dilate((a_obj > 0.5).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        s_cc, s_lbl = cv2.connectedComponents((a_shad > 0).astype(np.uint8), connectivity=8)
        if s_cc > 1:
            keep_s = np.zeros(s_cc, bool)
            keep_s[np.unique(s_lbl[obj_near & (s_lbl > 0)])] = True
            keep_s[0] = False
            a_shad = np.where(keep_s[s_lbl], a_shad, 0.0).astype(np.float32)

    edge_band = (a_obj > 0.01) & (a_obj < 0.96) & slab_zone
    fg_rgb = _decontaminate_fg(rgb, a_obj, edge_band)

    # Continuous Object (decontaminated fg_rgb, a_obj) OVER De-Baked Black Shadow (RGB=0, a_shad).
    a_comb = np.clip(a_obj + a_shad * (1.0 - a_obj), 0.0, 1.0)
    pm_comb = fg_rgb * a_obj[..., None]

    out_a = (1.0 - w_zone) * a_ming + w_zone * a_comb
    pm_out = (1.0 - w_zone[..., None]) * (rgb * a_ming[..., None]) + w_zone[..., None] * pm_comb
    out_rgb = np.where(out_a[..., None] > 1e-4, pm_out / np.maximum(out_a[..., None], 1e-4), 0.0)
    layer[..., :3] = np.clip(out_rgb, 0.0, 1.0)
    layer[..., 3] = np.clip(out_a, 0.0, 1.0)
    return True


def boxes_mask(
    parts: list[dict], sx: float, sy: float, width: int, height: int, pad: float | None = None
) -> np.ndarray:
    """A float mask, 1 inside the boxes of `parts` at the working size, each padded by `pad` pixels; with no `pad`,
    by the padding a part's layer may hold pixels in."""
    mask = np.zeros((height, width), np.float32)
    long_side = max(width, height)
    for part in parts:
        left, top, right, bottom = part["box"]
        x0, y0, x1, y1 = left * sx, top * sy, right * sx, bottom * sy
        around = pad
        if around is None:
            around = PAD_OF_LAYER * long_side + PAD_OF_BOX * max(x1 - x0, y1 - y0)
            if part["shadow"] != "none":
                around += SHADOW_PAD_OF_LAYER * long_side
        mask[
            max(0, int(y0 - around)) : min(height, int(y1 + around)),
            max(0, int(x0 - around)) : min(width, int(x1 + around)),
        ] = 1
    return mask


def over(layers: list[np.ndarray]) -> np.ndarray:
    """RGBA layers, top first, drawn over each other, as RGB; the last one is taken as solid."""
    rgb = np.zeros(layers[-1].shape[:2] + (3,), np.float32)
    for layer in reversed(layers):
        alpha = layer[..., 3:4]
        rgb = layer[..., :3] * alpha + rgb * (1 - alpha)
    return rgb


def distance(mask: np.ndarray) -> np.ndarray:
    """How far each set pixel of `mask` is from the nearest unset one, in pixels; 0 on the unset ones."""
    return cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
