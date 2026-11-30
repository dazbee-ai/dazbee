"""Unit tests for the auto-adaptive tight-silhouette FLUX.1-Fill-dev backdrop cleaner."""

import base64
import io

import numpy as np
from PIL import Image

import weights
from contract import Pieces
from pieces import make_pieces
from pieces.bg_clean import apply_background_clean, plan_background_clean
from workflow import flux_fill_graph


def _piece(part: str, kind: str, layer: int, x: int, y: int, rgba: np.ndarray) -> dict:
    return {
        "part": part,
        "kind": kind,
        "layer": layer,
        "x": x,
        "y": y,
        "width": rgba.shape[1],
        "height": rgba.shape[0],
        "pixels": rgba,
    }


def _bg_piece(w: int, h: int, color: tuple[int, int, int]) -> dict:
    rgba = np.full((h, w, 4), (*color, 255), dtype=np.uint8)
    return _piece("backdrop", "background", 3, 0, 0, rgba)


def test_flux_fill_graph_uses_premerged_unet_and_precomputed_cond():
    g = flux_fill_graph("bg.png", "mask.png", 1024, 1024, denoise=0.75, noise_mask=True)
    assert g["unet"]["inputs"]["unet_name"] == weights.FLUX_MERGED_UNET
    assert g["unet"]["inputs"]["weight_dtype"] == "default"
    assert g["shifted"]["class_type"] == "ModelSamplingFlux"
    assert (g["shifted"]["inputs"]["width"], g["shifted"]["inputs"]["height"]) == (1024, 1024)
    assert g["pos_raw"]["class_type"] == "LoadPrecomputedConditioning"
    assert g["pos"]["inputs"]["guidance"] == 30.0
    assert g["inpaint"]["inputs"]["noise_mask"] is True
    assert g["sampled"]["inputs"]["denoise"] == 0.75
    assert g["sampled"]["inputs"]["steps"] == 8
    # Zero runtime LoraLoader nodes (LoRAs are pre-merged into the BF16 UNet to avoid VRAM doubling).
    assert not any("LoraLoader" in node["class_type"] for node in g.values())


def test_clean_ming_bg_selects_polish_d075_with_tight_dilated_silhouette():
    h = w = 256
    bg_col = (50, 120, 180)
    orig = np.full((h, w, 3), bg_col, dtype=np.uint8)
    ming_bg = np.full((h, w, 3), bg_col, dtype=np.uint8)
    # Circular disc foreground (leaves corners of its bounding box unmasked!)
    yy, xx = np.ogrid[:h, :w]
    disc = ((xx - 128) ** 2 + (yy - 128) ** 2) <= 45**2
    orig[disc] = (230, 80, 60)
    # Ming cleaned the disc off the backdrop cleanly (matches bg_col!)
    disc_rgba = np.zeros((100, 100, 4), dtype=np.uint8)
    sub = disc[78:178, 78:178]
    disc_rgba[sub] = (230, 80, 60, 255)
    pieces = [_piece("badge", "cutout", 1, 78, 78, disc_rgba), _bg_piece(w, h, bg_col)]

    plan = plan_background_clean(Image.fromarray(orig), pieces, Image.fromarray(ming_bg))
    assert plan.mode == "d0.75_ming"
    assert plan.denoise == 0.75
    assert plan.noise_mask is True
    assert plan.use_orig is False
    # Tight silhouette mask covers the circle + dilation, NOT the far corners of its bounding box!
    mask_arr = np.asarray(plan.mask)
    assert mask_arr[128, 128] == 255
    assert mask_arr[78, 78] == 0


def test_stuck_duplicate_panel_under_front_text_triggers_d10_ming():
    h = w = 256
    orig = np.full((h, w, 3), (30, 50, 90), dtype=np.uint8)
    # Yellow panel covering 12% of canvas
    orig[80:160, 60:196] = (240, 210, 40)
    # Dark text sitting in front of the yellow panel
    orig[105:125, 80:176] = (20, 20, 30)
    # Ming removed the text cleanly from the yellow panel, but LEFT the yellow panel stuck in ming_bg!
    ming_bg = np.full((h, w, 3), (30, 50, 90), dtype=np.uint8)
    ming_bg[80:160, 60:196] = (240, 210, 40)

    text_rgba = np.full((20, 96, 4), (20, 20, 30, 255), dtype=np.uint8)
    panel_rgba = np.full((80, 136, 4), (240, 210, 40, 255), dtype=np.uint8)
    pieces = [
        _piece("headline", "text", 1, 80, 105, text_rgba),
        _piece("yellow_panel", "shape", 2, 60, 80, panel_rgba),
        _bg_piece(w, h, (30, 50, 90)),
    ]

    plan = plan_background_clean(Image.fromarray(orig), pieces, Image.fromarray(ming_bg))
    assert plan.mode == "d1.0_ming"
    assert plan.denoise == 1.0
    assert plan.noise_mask is False
    assert "stuck:yellow_panel" in plan.reason


def test_dead_flat_white_slab_over_dark_backdrop_triggers_d10_ming():
    h = w = 256
    orig = np.full((h, w, 3), (40, 60, 80), dtype=np.uint8)
    orig[80:160, 70:186] = (210, 120, 90)
    # Ming replaced the cutout with a dead-flat pure-white slab over the dark photo backdrop!
    ming_bg = np.full((h, w, 3), (40, 60, 80), dtype=np.uint8)
    ming_bg[80:160, 70:186] = (252, 252, 252)

    card_rgba = np.full((80, 116, 4), (210, 120, 90, 255), dtype=np.uint8)
    pieces = [_piece("card", "cutout", 1, 70, 80, card_rgba), _bg_piece(w, h, (40, 60, 80))]

    plan = plan_background_clean(Image.fromarray(orig), pieces, Image.fromarray(ming_bg))
    assert plan.mode == "d1.0_ming"
    assert plan.denoise == 1.0
    assert plan.noise_mask is False
    assert "slab:card" in plan.reason


def test_corrupt_ming_bg_switches_base_to_orig_d10():
    h = w = 256
    orig = np.full((h, w, 3), (50, 80, 110), dtype=np.uint8)
    orig[100:150, 100:150] = (230, 50, 50)
    # Ming shifted the entire unmasked backdrop by +40 brightness (out_mae = 40 > 15)
    ming_bg = np.full((h, w, 3), (90, 120, 150), dtype=np.uint8)

    box_rgba = np.full((50, 50, 4), (230, 50, 50, 255), dtype=np.uint8)
    pieces = [_piece("box", "shape", 1, 100, 100, box_rgba), _bg_piece(w, h, (90, 120, 150))]

    plan = plan_background_clean(Image.fromarray(orig), pieces, Image.fromarray(ming_bg))
    assert plan.mode == "d1.0_orig"
    assert plan.use_orig is True
    assert plan.denoise == 1.0
    assert np.array_equal(np.asarray(plan.base), orig)


def test_full_bleed_foreground_skips_cleaning():
    h = w = 256
    orig = np.full((h, w, 3), (120, 120, 120), dtype=np.uint8)
    ming_bg = orig.copy()
    full_rgba = np.full((h, w, 4), (200, 100, 50, 255), dtype=np.uint8)
    pieces = [_piece("cover", "shape", 1, 0, 0, full_rgba), _bg_piece(w, h, (120, 120, 120))]

    called = [0]

    def fake_clean(*_args):
        called[0] += 1
        return Image.fromarray(orig)

    plan = apply_background_clean(Image.fromarray(orig), pieces, Image.fromarray(ming_bg), fake_clean, (256, 256))
    assert plan.mode == "skip"
    assert called[0] == 0


def test_make_pieces_with_clean_background_updates_backdrop_and_falls_back_gracefully():
    h = w = 256
    bg = np.full((h, w, 4), (0.20, 0.35, 0.55, 1.0), np.float32)
    # Ming left a smudge in the backdrop behind the shape
    bg[90:150, 90:150, :3] = (0.85, 0.20, 0.20)
    l1 = np.zeros((h, w, 4), np.float32)
    l1[95:145, 95:145] = (0.95, 0.85, 0.15, 1.0)
    pic_rgb = l1[..., :3] * l1[..., 3:4] + np.full((h, w, 3), (0.20, 0.35, 0.55), np.float32) * (1 - l1[..., 3:4])
    pic = Image.fromarray((np.clip(pic_rgb, 0, 1) * 255).astype(np.uint8), mode="RGB")
    parts = [
        {
            "id": "badge",
            "kind": "shape",
            "shadow": "none",
            "layer": 1,
            "box": {"left": 370, "top": 370, "right": 570, "bottom": 570},
        },
        {
            "id": "bg",
            "kind": "background",
            "shadow": "none",
            "layer": 2,
            "box": {"left": 0, "top": 0, "right": 999, "bottom": 999},
        },
    ]
    seen_calls = []

    def fake_flux(base_rgb, mask_l, denoise, noise_mask, target_size):
        seen_calls.append((denoise, noise_mask, target_size))
        # Return spotless blue backdrop everywhere!
        return Image.new("RGB", base_rgb.size, (51, 89, 140))

    made = make_pieces(pic, parts, [l1, bg], clean_background=fake_flux)
    assert made is not None
    Pieces.model_validate(made)
    assert len(seen_calls) == 1
    assert seen_calls[0][2] == (256, 256)
    bg_item = made["items"][-1]
    bg_arr = np.asarray(Image.open(io.BytesIO(base64.b64decode(bg_item["png"]))).convert("RGBA"))
    # Smudge inside mask was replaced with clean blue (51, 89, 140)!
    assert abs(int(bg_arr[120, 120, 0]) - 51) <= 3
    assert abs(int(bg_arr[120, 120, 2]) - 140) <= 3
    assert int(bg_arr[120, 120, 3]) == 255

    # Returning None degrades gracefully without crashing or dropping pieces
    made_fallback = make_pieces(pic, parts, [l1, bg], clean_background=lambda *_: None)
    assert made_fallback is not None
    Pieces.model_validate(made_fallback)
