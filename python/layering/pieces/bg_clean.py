"""Auto-adaptive tight-silhouette backdrop cleaning using pre-merged BF16 `FLUX.1-Fill-dev`.

Given the original picture, Ming's raw backdrop, and the cut foreground pieces:
1. Builds a tight dilated alpha silhouette mask (12 px at 1024 px, scaled proportionally; never full bounding boxes)
   from planned foreground pieces (`kind != "other"`, `part is not None`), so any stuck cutout that has no
   foreground piece is never erased from the backdrop.
2. Detects Ming backdrop defects strictly on each piece's unoccluded pixels:
   - stuck duplicate cutout/panel (`same_frac > 0.45` on >= 2.5% unoccluded canvas)
   - dead-flat pure-white/black slab inconsistent with unmasked backdrop luminance
   - bright white glare over a dark backdrop
   - corrupt unmasked Ming backdrop (`out_mae > 15` -> switches base image from `ming_bg` to `orig`)
3. Selects the inpainting strength automatically:
   - Default (clean Ming BG): `denoise = 0.75, noise_mask = True` on `ming_bg` (polishes smudges/dents without
     hallucinating text or objects on flat graphic ads).
   - Defect detected: `denoise = 1.0, noise_mask = False` on `ming_bg` (or `orig` if corrupt Ming BG).
   - Full-bleed foreground (`mask_pct > 92%` or `< 0.1%`): skips cleaning cleanly.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageFilter

# Tight silhouette dilation radius (in pixels at 1024 px long side, scaled proportionally).
DILATE_AT_1024 = 12
DILATE_MIN = 6
# Alpha thresholds (0..255) for building the tight silhouette and measuring foreground coverage.
SILHOUETTE_ALPHA = 20
FG_ALPHA = 40
# Skip cleaning when the mask covers almost nothing or almost the entire canvas.
MIN_MASK_PCT = 0.1
MAX_MASK_PCT = 92.0
# Unoccluded piece coverage and defect detection thresholds (RGB 0..255 scale).
MIN_DEFECT_AREA_PCT = 2.5
STUCK_DIFF_MAX = 10.0
STUCK_SAME_FRAC = 0.45
SLAB_STD_MAX = 8.0
CORRUPT_OUT_MAE = 15.0
# Default polish vs full-reconstruction denoising settings.
POLISH_DENOISE = 0.75
RECONSTRUCT_DENOISE = 1.0
FEATHER_RADIUS = 3

# Callback: (base_rgb, mask_l, denoise, noise_mask, working_size) -> generated_rgb | None
BackgroundCleanFn = Callable[[Image.Image, Image.Image, float, bool, tuple[int, int]], Image.Image | None]


@dataclass(frozen=True)
class BackgroundCleanPlan:
    mode: str
    denoise: float
    noise_mask: bool
    use_orig: bool
    reason: str
    mask_pct: float
    mask: Image.Image
    base: Image.Image


def plan_background_clean(
    picture: Image.Image,
    pieces: list[dict],
    ming_bg: Image.Image,
) -> BackgroundCleanPlan:
    """Computes the tight dilated alpha silhouette mask and chooses `skip`, `d0.75_ming`, `d1.0_ming`, or
    `d1.0_orig`."""
    orig_im = picture.convert("RGB")
    width, height = orig_im.size
    ming_im = ming_bg.convert("RGB")
    if ming_im.size != (width, height):
        ming_im = ming_im.resize((width, height), Image.Resampling.LANCZOS)
    orig = np.asarray(orig_im, dtype=np.float32)
    ming = np.asarray(ming_im, dtype=np.float32)

    bg_idx = next(
        (i for i in range(len(pieces) - 1, -1, -1) if pieces[i].get("kind") in ("background", "photo")),
        None,
    )

    all_fg = np.zeros((height, width), dtype=bool)
    planned_fg = np.zeros((height, width), dtype=bool)
    union_sil = np.zeros((height, width), dtype=np.uint8)
    front_occ = np.zeros((height, width), dtype=bool)

    reasons: list[str] = []
    slab_candidates: list[tuple[str, float]] = []

    # Pieces are front-to-back, so `front_occ` tracks pixels covered by earlier (front) pieces.
    for idx, piece in enumerate(pieces):
        if idx == bg_idx:
            continue
        bx, by, bw, bh = int(piece["x"]), int(piece["y"]), int(piece["width"]), int(piece["height"])
        rgba = piece["pixels"]
        if rgba.shape[0] != bh or rgba.shape[1] != bw:
            rgba = np.asarray(
                Image.fromarray(rgba, mode="RGBA").resize((bw, bh), Image.Resampling.BILINEAR),
                dtype=np.uint8,
            )
        alpha = rgba[..., 3]
        y0, y1 = max(0, by), min(height, by + bh)
        x0, x1 = max(0, bx), min(width, bx + bw)
        if y1 <= y0 or x1 <= x0:
            continue
        sub_a = alpha[y0 - by : y1 - by, x0 - bx : x1 - bx]

        pm = np.zeros((height, width), dtype=bool)
        pm[y0:y1, x0:x1] = sub_a > FG_ALPHA
        all_fg |= pm

        part = piece.get("part")
        kind = piece.get("kind")
        if kind != "other" and part:
            planned_fg |= pm
            union_sil[y0:y1, x0:x1] = np.maximum(
                union_sil[y0:y1, x0:x1],
                (sub_a > SILHOUETTE_ALPHA).astype(np.uint8) * 255,
            )

            # Inspect Ming BG defects strictly on UNOCCLUDED pixels of this piece.
            vis = pm & (~front_occ)
            vis_pct = float(vis.mean()) * 100.0
            if kind in ("cutout", "shape", "graphic") and vis_pct >= MIN_DEFECT_AREA_PCT:
                diff_om = np.abs(ming[vis] - orig[vis]).mean(axis=1)
                same_frac = float((diff_om < STUCK_DIFF_MAX).mean())
                if same_frac > STUCK_SAME_FRAC:
                    reasons.append(f"stuck:{part}")
                m_std = float(ming[vis].std())
                m_mean = float(ming[vis].mean())
                if m_std < SLAB_STD_MAX and (m_mean > 240.0 or m_mean < 12.0):
                    slab_candidates.append((str(part), m_mean))

        front_occ |= pm

    rad = max(DILATE_MIN, round(DILATE_AT_1024 * max(width, height) / 1024.0))
    mask = Image.fromarray(union_sil, mode="L").filter(ImageFilter.MaxFilter(rad * 2 + 1))

    unmasked = ~all_fg
    out_mae = float(np.abs(ming[unmasked] - orig[unmasked]).mean()) if unmasked.any() else 0.0
    if int(unmasked.sum()) > 500:
        u_lum = float(orig[unmasked].mean())
        for part_name, m_mean in slab_candidates:
            if (m_mean > 240.0 and u_lum < 225.0) or (m_mean < 12.0 and u_lum > 30.0):
                reasons.append(f"slab:{part_name}")
        if int(planned_fg.sum()) > 500:
            u_lv = orig[unmasked].mean(axis=1)
            m_lv = ming[planned_fg].mean(axis=1)
            if (
                float(np.percentile(m_lv, 90) - np.percentile(u_lv, 90)) > 90.0
                and float(m_lv.mean() - u_lv.mean()) > 65.0
                and u_lum < 110.0
            ):
                reasons.append("glare")

    use_orig = out_mae > CORRUPT_OUT_MAE
    if use_orig:
        reasons.append(f"corrupt_ming(mae={out_mae:.0f})")

    mask_pct = round(float((np.asarray(mask) > 127).mean()) * 100.0, 1)
    if mask_pct < MIN_MASK_PCT or mask_pct > MAX_MASK_PCT:
        mode, denoise, noise_mask, reason = "skip", 0.0, False, f"skip(msk={mask_pct}%)"
    elif reasons:
        mode = "d1.0_orig" if use_orig else "d1.0_ming"
        denoise, noise_mask, reason = RECONSTRUCT_DENOISE, False, ",".join(reasons[:2])
    else:
        mode, denoise, noise_mask, reason = "d0.75_ming", POLISH_DENOISE, True, "clean_polish"

    return BackgroundCleanPlan(
        mode=mode,
        denoise=denoise,
        noise_mask=noise_mask,
        use_orig=use_orig,
        reason=reason,
        mask_pct=mask_pct,
        mask=mask,
        base=orig_im if use_orig else ming_im,
    )


def apply_background_clean(
    picture: Image.Image,
    pieces: list[dict],
    ming_bg: Image.Image,
    clean_background: BackgroundCleanFn,
    working_size: tuple[int, int],
) -> BackgroundCleanPlan:
    """Runs `plan_background_clean`, invokes `clean_background` when not skipped, feathers the generated pixels
    into the base backdrop inside the dilated silhouette mask, and updates the backdrop piece's RGBA pixels in place."""
    plan = plan_background_clean(picture, pieces, ming_bg)
    if plan.mode == "skip":
        return plan
    bg_idx = next(
        (i for i in range(len(pieces) - 1, -1, -1) if pieces[i].get("kind") in ("background", "photo")),
        None,
    )
    if bg_idx is None:
        return plan

    gen = clean_background(plan.base, plan.mask, plan.denoise, plan.noise_mask, working_size)
    if gen is None:
        return plan

    width, height = plan.base.size
    gen_rgb = gen.convert("RGB")
    if gen_rgb.size != (width, height):
        gen_rgb = gen_rgb.resize((width, height), Image.Resampling.LANCZOS)

    soft = plan.mask.filter(ImageFilter.GaussianBlur(radius=FEATHER_RADIUS))
    alpha = (np.asarray(soft, dtype=np.float32) / 255.0)[..., None]
    blended = np.asarray(plan.base, dtype=np.float32) * (1.0 - alpha) + np.asarray(gen_rgb, dtype=np.float32) * alpha
    blended_u8 = np.clip(blended + 0.5, 0, 255).astype(np.uint8)

    bg_piece = pieces[bg_idx]
    bx, by, bw, bh = int(bg_piece["x"]), int(bg_piece["y"]), int(bg_piece["width"]), int(bg_piece["height"])
    if (bx, by, bw, bh) == (0, 0, width, height):
        out = bg_piece["pixels"].copy()
        out[..., :3] = blended_u8
        bg_piece["pixels"] = out
    else:
        out = bg_piece["pixels"].copy()
        out[..., :3] = blended_u8[by : by + bh, bx : bx + bw]
        bg_piece["pixels"] = out
    return plan
